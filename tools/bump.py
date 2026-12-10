# 版を上げる：index.html の build 番号・自作ファイルの ?v= ・version.json をそろえる
import re, time, json, os, glob
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
v = time.strftime('%Y%m%d-%H%M', time.gmtime())
p = os.path.join(root, 'index.html'); s = open(p, encoding='utf8').read()
s = re.sub(r'<meta name="zukan-build" content="[^"]*">', f'<meta name="zukan-build" content="{v}">', s)
s = re.sub(r'(href|src)="((?:css|js)/[^"?]+|firebase-config\.js)(\?v=[^"]*)?"', lambda m: f'{m.group(1)}="{m.group(2)}?v={v}"', s)
open(p, 'w', encoding='utf8').write(s)
# js の中の import にも版をつける（古いファイルが残らないように）
for f in glob.glob(os.path.join(root, 'js', '*.js')):
    t = open(f, encoding='utf8').read()
    t2 = re.sub(r"""(from\s+['"]\./[^'"?]+\.js)(\?v=[^'"]*)?(['"])""", lambda m: f'{m.group(1)}?v={v}{m.group(3)}', t)
    if t2 != t: open(f, 'w', encoding='utf8').write(t2)
json.dump({'v': v}, open(os.path.join(root, 'version.json'), 'w'))
print(v)
