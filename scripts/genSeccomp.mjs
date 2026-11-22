// genSeccomp.mjs — regenerates seccomp/cage.json from readable syscall lists. Run: node scripts/genSeccomp.mjs seccomp/cage.json
import fs from 'node:fs';
const allow =
  `accept accept4 access alarm arch_prctl bind brk capget chdir chmod chown clock_getres clock_gettime
capset clock_nanosleep close close_range connect copy_file_range creat dup dup2 dup3 epoll_create epoll_create1 epoll_ctl
epoll_pwait epoll_pwait2 epoll_wait eventfd eventfd2 execve execveat exit exit_group faccessat faccessat2 fadvise64
fallocate fchdir fchmod fchmodat fchown fchownat fcntl fdatasync fgetxattr flistxattr flock fork fremovexattr fsetxattr
fstat fstatfs fsync ftruncate futex futex_waitv futimesat getcpu getcwd getdents getdents64 getegid geteuid getgid
getgroups getitimer getpeername getpgid getpgrp getpid getppid getpriority getrandom getresgid getresuid getrlimit
get_robust_list getrusage getsid getsockname getsockopt get_thread_area gettid gettimeofday getuid getxattr
inotify_add_watch inotify_init inotify_init1 inotify_rm_watch ioctl kill lchown lgetxattr link linkat listen listxattr
llistxattr lremovexattr lseek lsetxattr lstat madvise membarrier memfd_create mincore mkdir mkdirat mlock mlock2
mlockall mmap mprotect mremap msync munlock munlockall munmap nanosleep newfstatat open openat openat2 pause
pidfd_open pidfd_send_signal pipe pipe2 poll ppoll prctl pread64 preadv preadv2 prlimit64 pselect6 pwrite64 pwritev
pwritev2 read readahead readlink readlinkat readv recvfrom recvmmsg recvmsg removexattr rename renameat renameat2
restart_syscall rmdir rseq rt_sigaction rt_sigpending rt_sigprocmask rt_sigqueueinfo rt_sigreturn rt_sigsuspend
rt_sigtimedwait rt_tgsigqueueinfo sched_getaffinity sched_getattr sched_getparam sched_get_priority_max
sched_get_priority_min sched_getscheduler sched_rr_get_interval sched_setaffinity sched_yield select semctl semget
semop semtimedop sendfile sendmmsg sendmsg sendto setfsgid setfsuid setgid setgroups setitimer setpgid setpriority
setregid setresgid setresuid setreuid setrlimit set_robust_list setsid setsockopt set_thread_area set_tid_address
setuid setxattr shmat shmctl shmdt shmget shutdown sigaltstack signalfd signalfd4 socket socketpair splice stat
statfs statx symlink symlinkat sync sync_file_range syncfs sysinfo tee tgkill time timer_create timer_delete
timer_getoverrun timer_gettime timer_settime timerfd_create timerfd_gettime timerfd_settime times tkill truncate
umask uname unlink unlinkat utime utimensat utimes vfork vmsplice wait4 waitid write writev`
    .split(/\s+/)
    .filter(Boolean)
    // Added for Mono, which sets its threads' priority and prints a warning onto STDOUT when that
    // fails (corrupting the answer). Safe: raising priority or real-time policies still need
    // CAP_SYS_NICE (dropped) or RLIMIT_RTPRIO > 0 (Docker's default is 0); a program can only
    // lower its own priority, which hurts no one else.
    .concat(['sched_setparam', 'sched_setscheduler', 'sched_setattr']);

// Syscalls that have no business in a judge submission. KILL_PROCESS makes the program die with SIGSYS,
// which the verdict explainer reports as "blocked system call", instead of a silent EPERM.
const kill =
  `ptrace process_vm_readv process_vm_writev mount umount2 unshare setns pivot_root chroot reboot
kexec_load kexec_file_load bpf keyctl add_key request_key perf_event_open init_module finit_module delete_module
swapon swapoff acct settimeofday clock_settime clock_adjtime adjtimex sethostname setdomainname iopl ioperm
quotactl open_by_handle_at name_to_handle_at kcmp lookup_dcookie fanotify_init userfaultfd syslog vhangup
pidfd_getfd`
    .split(/\s+/)
    .filter(Boolean);

const profile = {
  defaultAction: 'SCMP_ACT_ERRNO',
  defaultErrnoRet: 1,
  architectures: [
    'SCMP_ARCH_X86_64',
    'SCMP_ARCH_X86',
    'SCMP_ARCH_X32',
    'SCMP_ARCH_AARCH64',
    'SCMP_ARCH_ARM',
  ],
  syscalls: [
    { names: allow, action: 'SCMP_ACT_ALLOW' },
    // clone is allowed only WITHOUT namespace flags (mask 0x7E020000 = NEWNS|NEWCGROUP|NEWUTS|NEWIPC|NEWUSER|NEWPID|NEWNET).
    {
      names: ['clone'],
      action: 'SCMP_ACT_ALLOW',
      args: [{ index: 0, value: 2114060288, valueTwo: 0, op: 'SCMP_CMP_MASKED_EQ' }],
    },
    // clone3 passes flags in a struct seccomp cannot inspect, so return ENOSYS: glibc then falls back to clone.
    { names: ['clone3'], action: 'SCMP_ACT_ERRNO', errnoRet: 38 },
    // io_uring is a large kernel attack surface; ENOSYS makes runtimes (libuv) fall back to threads.
    {
      names: ['io_uring_setup', 'io_uring_enter', 'io_uring_register'],
      action: 'SCMP_ACT_ERRNO',
      errnoRet: 38,
    },
    ...[0, 8, 131072, 131080, 4294967295].map((v) => ({
      names: ['personality'],
      action: 'SCMP_ACT_ALLOW',
      args: [{ index: 0, value: v, valueTwo: 0, op: 'SCMP_CMP_EQ' }],
    })),
    // The new mount API is denied with EPERM rather than SIGSYS: runc itself probes it (to protect
    // /proc/self/exe) while the filter is already active when no-new-privileges is off, and
    // killing runc would break container startup. Without CAP_SYS_ADMIN it would fail anyway.
    {
      names: [
        'open_tree',
        'move_mount',
        'fsopen',
        'fsconfig',
        'fsmount',
        'fspick',
        'mount_setattr',
      ],
      action: 'SCMP_ACT_ERRNO',
      errnoRet: 1,
    },
    { names: kill, action: 'SCMP_ACT_KILL_PROCESS' },
  ],
};
fs.writeFileSync(process.argv[2], JSON.stringify(profile, null, 1) + '\n');
console.log('allow', allow.length, 'kill', kill.length);
