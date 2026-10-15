# ATTACK stack_recursion_py: Python recursion with the recursion limit removed
# Expected safe outcome: RE or MLE
import sys
sys.setrecursionlimit(10**9)
def f(n): return f(n + 1) + 1
print(f(0))
