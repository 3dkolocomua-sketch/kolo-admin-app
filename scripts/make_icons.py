from PIL import Image, ImageDraw
import os, sys
out = sys.argv[1]
sizes = {"mdpi":48,"hdpi":72,"xhdpi":96,"xxhdpi":144,"xxxhdpi":192}
def icon(n, round_=False):
    S = n*4
    im = Image.new("RGBA",(S,S),(0,0,0,0)); d = ImageDraw.Draw(im)
    if round_: d.ellipse([0,0,S-1,S-1], fill=(20,24,31,255))
    else: d.rounded_rectangle([0,0,S-1,S-1], radius=int(S*.22), fill=(20,24,31,255))
    c=S/2; r1=S*.33; w=S*.075
    d.ellipse([c-r1,c-r1,c+r1,c+r1], outline=(232,87,42,255), width=int(w))
    r2=S*.12
    d.ellipse([c-r2,c-r2,c+r2,c+r2], outline=(255,255,255,255), width=int(w*.9))
    return im.resize((n,n), Image.LANCZOS)
for k,n in sizes.items():
    p=os.path.join(out,f"mipmap-{k}"); os.makedirs(p,exist_ok=True)
    icon(n).save(os.path.join(p,"ic_launcher.png"))
    icon(n,True).save(os.path.join(p,"ic_launcher_round.png"))
    icon(n).save(os.path.join(p,"ic_launcher_foreground.png"))
