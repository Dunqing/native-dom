# Measurement only: drop `arguments` from getAttribute/setAttribute (changes getAttribute() vs getAttribute(undefined)).
import sys; p=sys.argv[1]; s=open(p,encoding='latin1').read()
a='\tgetAttribute(name) {\n\t\tif (arguments.length === 0) requireArguments(0, 1, "getAttribute", "Element");'
b='\tgetAttribute(name) {\n\t\tif (name === void 0) requireArguments(0, 1, "getAttribute", "Element");'
c='\tsetAttribute(name, value) {\n\t\tif (arguments.length < 2) requireArguments(arguments.length, 2, "setAttribute", "Element");'
d='\tsetAttribute(name, value) {\n\t\tif (value === void 0) requireArguments(name === void 0 ? 0 : 1, 2, "setAttribute", "Element");'
assert s.count(a)==1 and s.count(c)==1, (s.count(a), s.count(c))
open(p,'w',encoding='latin1').write(s.replace(a,b).replace(c,d))
