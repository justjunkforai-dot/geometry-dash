# qash.py <folder> <out.jpg> <cols> <a> <b>   the pictures of a folder in order, small, with shot and frame
import sys,os,json; from PIL import Image,ImageDraw; D=os.path.dirname(os.path.abspath(__file__))+'/'; f,o,c,a,b=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5])
B=json.load(open(D+'beats.json')); at=[];t=0
for k,n in B.items(): at.append((t*60/115.83*24,k)); t+=n
n=[x for x in sorted(os.listdir(D+f)) if x.endswith('.png') and len(x)==9 and a<=int(x[:5])<b]; w,h=216,384; S=Image.new('RGB',(c*w,-(-len(n)//c)*h)); g=ImageDraw.Draw(S)
for i,x in enumerate(n): k=[s for q,s in at if q<=int(x[:5])+.01][-1]; S.paste(Image.open(D+f+'/'+x).convert('RGB').resize((w,h)),(i%c*w,i//c*h)); g.text((i%c*w+5,i//c*h+4),f'{k} {int(x[:5])}',fill=(255,255,0))
S.save(D+o,quality=88); print(len(n),S.size)
