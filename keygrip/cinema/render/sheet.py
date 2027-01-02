# python3 sheet.py <out.jpg> <cols> <folder> [names...]
import sys; from PIL import Image, ImageDraw; import os
out, cols, d = sys.argv[1], int(sys.argv[2]), sys.argv[3]; n = sys.argv[4:] or sorted(f[:-4] for f in os.listdir(d) if f.endswith('.png')); I = [Image.open(f'{d}/{q}.png').convert('RGB') for q in n if os.path.exists(f'{d}/{q}.png')]; n = [q for q in n if os.path.exists(f'{d}/{q}.png')]; w, h = I[0].size; rows = -(-len(I) // cols); S = Image.new('RGB', (w * cols, h * rows))
for i, m in enumerate(I): S.paste(m.resize((w, h)), (i % cols * w, i // cols * h)); ImageDraw.Draw(S).text((i % cols * w + 6, i // cols * h + 4), n[i], fill=(255, 255, 0))
S.save(out, quality=88); print(S.size)
