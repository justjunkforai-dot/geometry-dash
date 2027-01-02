# Starts render.py and says in plain words when something goes wrong.
import sys, os, runpy, traceback; A = os.path.dirname(os.path.abspath(__file__)) + os.sep
try: runpy.run_path(A + 'render.py', run_name='__main__')
except SystemExit as e:
    if isinstance(e.code, str): print('\n  ' + e.code + '\n', flush=True)
except BaseException:
    open(os.path.dirname(os.path.dirname(A)) + os.sep + 'PROBLEM.txt', 'w', encoding='utf-8').write(traceback.format_exc()); print('\n  STOP  Something went wrong. Send the file PROBLEM.txt to Claude. Finished pictures are safe.\n', flush=True)
