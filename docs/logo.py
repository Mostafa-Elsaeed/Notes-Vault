"""Draws the Quanta mark. Coordinates are those of the original picture, five times enlarged."""
import math
CX,CY=474,522
def rot(p,k):
    a=math.radians(60*k); x,y=p[0]-CX,p[1]-CY
    return (CX+x*math.cos(a)-y*math.sin(a), CY+x*math.sin(a)+y*math.cos(a))
f=lambda p:f"{p[0]:.1f},{p[1]:.1f}"
def rounded(points,r,close=True):
    """A polygon with round corners; when open, its ends stay as they are."""
    n=len(points); out=[]
    for i,p in enumerate(points):
        if not close and i in(0,n-1): out.append(("M" if i==0 else "L")+f(p)); continue
        a,b=points[i-1],points[(i+1)%n]
        u=[(q[0]-p[0],q[1]-p[1]) for q in(a,b)]; l=[math.hypot(*v) for v in u]; u=[(v[0]/m,v[1]/m) for v,m in zip(u,l)]
        ang=math.acos(max(-1,min(1,u[0][0]*u[1][0]+u[0][1]*u[1][1]))); rr=r[i] if isinstance(r,list) else r; d=rr/math.tan(ang/2)
        s=(p[0]+u[0][0]*d,p[1]+u[0][1]*d); e=(p[0]+u[1][0]*d,p[1]+u[1][1]*d)
        sweep=1 if (u[0][0]*u[1][1]-u[0][1]*u[1][0])<0 else 0
        out.append(("M" if not out else "L")+f(s)+f"A{rr},{rr} 0 0 {sweep} {f(e)}")
    return "".join(out)+("Z" if close else "")
hexa=lambda R:[(CX+R*math.sin(math.radians(60*i)),CY-R*math.cos(math.radians(60*i))) for i in range(6)]
OUT=rounded(hexa(480),130); HOLE=rounded(hexa(285),60)
RING=OUT+HOLE
top=(474,-21)
side=lambda y:474+(y+21)/1.732
S=(948-side(262),262); L=rot((452,259),1)
FILLS=[];LINES=[]
for k in range(6):
    s,t,l,h=[rot(p,k) for p in(S,top,(side(400),400),(474,300))]
    FILLS.append(rounded([s,t,l,h],[0.01,104,0.01,0.01]))
    LINES.append(rounded([rot((948-side(250),250),k),t,l],104,False))
TAIL="M329,722L486,628Q552,585 618,628L980,858L866,924Q826,948 780,920L531,760Q440,690 362,744Z"
TAIL_IN="M440,684L508,646Q550,624 596,650L916,859L852,893Q826,904 800,888L556,732Q500,694 440,684Z"
BASE=[("0","#22D3EE"),(".45","#5089EC"),("1","#7C3AED")]
LINE=[("0","#00F0FF"),(".5","#5CA4FA"),("1","#8B3DF6")]
DARK=[("0","#3E7BD6"),(".5","#4338B4"),("1","#5B2FA6")]
TL=[("0","#35D5F5"),(".45","#6A8FFB"),("1","#A23BF7")]
TD=[("0","#2C5C90"),("1","#372A86")]
G={"base":((150,150),(800,900),BASE),"line":((120,200),(760,960),LINE),"dark":((150,250),(760,850),DARK),"tail":((330,650),(960,880),TL),"tin":((450,650),(900,880),TD)}
def svg_defs():
    return "<defs>"+"".join(f'<linearGradient id="{n}" gradientUnits="userSpaceOnUse" x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}">'+"".join(f'<stop offset="{o}" stop-color="{c}"/>' for o,c in st)+"</linearGradient>" for n,(a,b,st) in G.items())+f'<clipPath id="ring"><path clip-rule="evenodd" d="{RING}"/></clipPath></defs>'
def mark():
    return (f'<path fill="url(#base)" fill-rule="evenodd" d="{RING}"/><g clip-path="url(#ring)"><path fill="url(#dark)" d="{"".join(FILLS)}"/>'
      f'<path fill="none" stroke="url(#line)" stroke-width="38" d="{"".join(LINES)}"/></g><path fill="url(#tail)" d="{TAIL}"/><path fill="url(#tin)" d="{TAIL_IN}"/>')

# ---------- the files made of it ----------

VIEW = "18 18 1000 1008"


def svg(body, view, size="", defs=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}"{size}>{svg_defs()}{defs}{body}</svg>\n'


def tile(radius, scale):
    """The mark on a dark tile of 512 x 512."""
    move = f"translate({256 - 518 * scale:.2f} {256 - 522 * scale:.2f}) scale({scale})"
    defs = '<linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232833"/><stop offset="1" stop-color="#0D1017"/></linearGradient>'
    return svg(f'<rect width="512" height="512" rx="{radius}" fill="url(#tile)"/><g transform="{move}">{mark()}</g>', "0 0 512 512", defs=defs)


def word():
    """QUANTA, drawn with lines: a picture in a README cannot bring a font along."""
    lines = "M29,6A23,23 0 1 0 29,52A23,23 0 1 0 29,6M31,36L53,57M72,0V32A20,20 0 0 0 112,32V0M249,6H297M273,6V58"
    a = lambda x: f"M{x},58L{x + 24},0H{x + 34}L{x + 58},58H{x + 45}L{x + 29},19L{x + 13},58ZM{x + 16},36H{x + 42}V47H{x + 12}Z"
    n = "M190,58V0H201L231,38V0H243V58H232L202,20V58Z"
    return f'<path fill="none" stroke="#FFFFFF" stroke-width="12" d="{lines}"/><path fill="#FFFFFF" d="{a(124)}{n}{a(297)}"/>'


def banner():
    text = 'font-family="Inter,Segoe UI,Helvetica,Arial,sans-serif" text-anchor="middle"'
    body = (
        '<rect width="960" height="420" rx="24" fill="#0B0E16"/>'
        f'<g transform="scale(.6)">{network().split(">", 1)[1].rsplit("</svg>", 1)[0]}</g>'
        f'<g transform="translate(385.4 21.2) scale(.2)">{mark()}</g><g transform="translate(301 254)">{word()}</g>'
        f'<text x="480" y="350" font-size="19" letter-spacing="1" fill="#A6ADBB" {text}>THE NETWORKED NOTE ARCHITECTURE</text>'
        f'<text x="480" y="382" font-size="17" fill="#8790A0" {text}>Self-Hosted • Connected • Extensible</text>'
    )
    return svg(body, "0 0 960 420", ' role="img" aria-label="Quanta: the networked note architecture"')


def network():
    """Connected notes on a grid, faint enough for text on top, on dark and light."""
    import random

    dice = random.Random(7)
    dots = [(x * 200 + dice.randint(-70, 70), y * 200 + dice.randint(-70, 70), dice.choice((3, 4, 6, 9))) for x in range(1, 8) for y in range(5) if dice.random() < 0.8]
    lines = [(a, b) for i, a in enumerate(dots) for b in dots[i + 1:] if math.dist(a[:2], b[:2]) < 215]
    grid = "".join(f"M{x},0V900" for x in range(0, 1601, 160)) + "".join(f"M0,{y}H1600" for y in range(50, 900, 160))
    # Empty in the middle, where the form is.
    away = lambda x, y: min(1, max(0.15, (math.hypot((x - 800) / 1.3, y - 450) - 150) / 350))
    body = f'<path d="{grid}" stroke="#7C8DB5" stroke-opacity=".08"/><g stroke="#6C8CFF">'
    body += "".join(f'<path d="M{a[0]},{a[1]}L{b[0]},{b[1]}" stroke-opacity="{0.22 * away((a[0] + b[0]) / 2, (a[1] + b[1]) / 2):.2f}"/>' for a, b in lines)
    tone = lambda x: "#22B8E8" if x < 560 else "#5C7CFA" if x < 1060 else "#8B5CF6"
    body += "</g>" + "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{tone(x)}" fill-opacity="{0.45 * away(x, y):.2f}"/>' for x, y, r in dots)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" fill="none">{body}</svg>\n'


def android(mono):
    def path(d, attr, name, extra=""):
        a, b, stops = G[name]
        items = "".join(f'<item android:color="#FF{c[1:]}" android:offset="{float(o)}" />' for o, c in stops)
        return (f'<path android:pathData="{d}" {extra}><aapt:attr name="android:{attr}"><gradient android:type="linear" android:startX="{a[0]}" '
                f'android:startY="{a[1]}" android:endX="{b[0]}" android:endY="{b[1]}">{items}</gradient></aapt:attr></path>')

    # The launcher cuts off up to a third of the 108: the mark stays inside.
    scale = 0.058
    if mono:  # For home screens where all icons have one colour
        body = "".join(f'<path android:pathData="{d}" android:fillColor="#FFFFFF" />' for d in (CLIP, TAIL))
    else:
        body = path(RING, "fillColor", "base", 'android:fillType="evenOdd" ')
        # A clip-path knows no even-odd: see CLIP.
        body += f'<group><clip-path android:pathData="{CLIP}" />'
        body += path("".join(FILLS), "fillColor", "dark") + path("".join(LINES), "strokeColor", "line", 'android:strokeWidth="38" ') + "</group>"
        body += path(TAIL, "fillColor", "tail") + path(TAIL_IN, "fillColor", "tin")
    return (f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by docs/logo.py -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" '
            f'android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">'
            f'<group android:scaleX="{scale}" android:scaleY="{scale}" android:translateX="{54 - 512 * scale:.3f}" android:translateY="{54 - 522 * scale:.3f}">{body}</group></vector>\n').replace("><", ">\n<")


# The hole runs the other way around, so that it is a hole for the usual rule, too.
CLIP = OUT + rounded(hexa(285)[::-1], 60)

if __name__ == "__main__":
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent
    res = root / "android/app/src/main/res/drawable"
    for name, text in {
        root / "docs/quanta.svg": banner(),
        root / "frontend/public/quanta.svg": svg(mark(), VIEW),
        root / "frontend/public/network.svg": network(),
        root / "frontend/src/app/icon.svg": tile(112, 0.4),
        root / "docs/app-icon.svg": tile(0, 0.34),
        res / "logo.xml": android(False),
        res / "logo_mono.xml": android(True),
    }.items():
        name.write_text(text, encoding="utf-8")
