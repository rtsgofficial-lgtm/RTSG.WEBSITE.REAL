#!/usr/bin/env python3
"""Build the independently drawn RTSG Extended display typeface.

No dependencies: creates a TrueType sfnt and WOFF wrapper from polygon outlines.
Reference coordinates: 420-unit cap height, 90-unit horizontal strokes and
165-unit vertical strokes. The glyphs are scaled to a 700-unit cap height.
"""
import math, struct, time, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'client/public/fonts'
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'RTSGExtended-Regular'
CAP = 420
SCALE = 5/3
SB = 62

def rect(x0,y0,x1,y1): return [(x0,y0),(x0,y1),(x1,y1),(x1,y0)]
def p(*coords): return list(zip(coords[::2],coords[1::2]))
def glyph(width,*contours): return width, list(contours)
def hole(x0,y0,x1,y1): return rect(x0,y0,x1,y1)[::-1]
def a(shape): return sum(x*y2-x2*y for (x,y),(x2,y2) in zip(shape,shape[1:]+shape[:1]))/2
# All exterior contours clockwise; enclosed counters counterclockwise.
def outer(poly): return poly if a(poly)<0 else poly[::-1]
def inner(poly): return poly if a(poly)>0 else poly[::-1]

g = {}
# Broad, machined letterforms. R/T/S/G faithfully follow the supplied logo's
# geometry; the remainder are independent extensions of its visual language.
g['A'] = glyph(940, outer(p(0,0, 205,420, 735,420, 940,0, 755,0, 710,95, 230,95, 185,0)), inner(p(275,185, 343,330, 597,330, 665,185)))
g['B'] = glyph(930, outer(p(0,0, 0,420, 930,420, 930,240, 865,210, 930,180, 930,0)), hole(165,246,765,330), hole(165,90,765,161))
g['C'] = glyph(930, outer(p(0,0,0,420,930,420,930,330,165,330,165,90,930,90,930,0)))
g['D'] = glyph(940, outer(p(0,0,0,420,808,420,940,352,940,68,808,0)), inner(p(165,90,772,90,775,330,165,330)))
g['E'] = glyph(920, outer(p(0,0,0,420,920,420,920,330,165,330,165,255,805,255,805,165,165,165,165,90,920,90,920,0)))
g['F'] = glyph(910, outer(p(0,0,0,420,910,420,910,330,165,330,165,240,795,240,795,150,165,150,165,0)))
g['G'] = glyph(1000, outer(p(0,0,0,420,1000,420,1000,330,165,330,165,90,830,90,830,166,305,166,305,256,1000,256,1000,0)))
g['H'] = glyph(940, outer(p(0,0,0,420,165,420,165,255,775,255,775,420,940,420,940,0,775,0,775,165,165,165,165,0)))
g['I'] = glyph(450, outer(p(0,0,0,90,142,90,142,330,0,330,0,420,450,420,450,330,308,330,308,90,450,90,450,0)))
g['J'] = glyph(890, outer(p(0,0,0,160,165,160,165,90,725,90,725,420,890,420,890,0)))
g['K'] = glyph(930, outer(p(0,0,0,420,165,420,165,246,695,420,930,420,445,214,930,0,695,0,165,180,165,0)))
g['L'] = glyph(875, outer(p(0,0,0,420,165,420,165,90,875,90,875,0)))
g['M'] = glyph(1110, outer(p(0,0,0,420,170,420,555,185,940,420,1110,420,1110,0,945,0,945,292,555,63,165,292,165,0)))
g['N'] = glyph(950, outer(p(0,0,0,420,170,420,785,123,785,420,950,420,950,0,780,0,165,297,165,0)))
g['O'] = glyph(960, rect(0,0,960,420), hole(165,90,795,330))
g['P'] = glyph(920, outer(p(0,0,0,226,755,226,755,330,0,330,0,420,920,420,920,136,165,136,165,0)))
# The Q maintains the squared O body and carries a diagonal tail below the baseline.
g['Q'] = glyph(1000, outer(p(0,0,0,420,960,420,960,60,1000,-55,805,-55,750,0)), inner(p(165,90,695,90,606,180,795,180,795,330,165,330)))
g['R'] = glyph(920, outer(p(0,0,0,226,755,226,755,330,0,330,0,420,920,420,920,152,588,152,925,0,722,0,410,145,165,145,165,0)))
g['S'] = glyph(930, outer(p(0,0,0,90,815,90,815,166,0,166,0,420,930,420,930,330,115,330,115,254,930,254,930,0)))
g['T'] = glyph(970, outer(p(0,330,0,420,970,420,970,330,568,330,568,0,402,0,402,330)))
g['U'] = glyph(940, outer(p(0,0,0,420,165,420,165,90,775,90,775,420,940,420,940,0)))
g['V'] = glyph(950, outer(p(0,420,185,420,475,105,765,420,950,420,570,0,380,0)))
g['W'] = glyph(1190, outer(p(0,420,175,420,350,110,510,420,680,420,840,110,1015,420,1190,420,950,0,760,0,595,300,430,0,240,0)))
g['X'] = glyph(940, outer(p(0,0,365,210,0,420,225,420,470,277,715,420,940,420,575,210,940,0,715,0,470,143,225,0)))
g['Y'] = glyph(940, outer(p(0,420,230,420,470,240,710,420,940,420,552,141,552,0,388,0,388,141)))
g['Z'] = glyph(930, outer(p(0,0,0,90,678,330,0,330,0,420,930,420,930,330,252,90,930,90,930,0)))
# Numerals, with the same cap height, geometry, and proportions.
g['0'] = glyph(960, outer(p(0,58,0,362,115,420,845,420,960,362,960,58,845,0,115,0)), hole(165,90,795,330))
g['1'] = glyph(510, outer(p(0,330,0,420,330,420,330,90,510,90,510,0,0,0,0,90,165,90,165,330)))
g['2'] = glyph(930, outer(p(0,0,0,254,765,254,765,330,0,330,0,420,930,420,930,166,165,166,165,90,930,90,930,0)))
g['3'] = glyph(930, outer(p(0,0,0,90,765,90,765,165,220,165,220,255,765,255,765,330,0,330,0,420,930,420,930,0)))
g['4'] = glyph(930, outer(p(0,165,0,420,165,420,165,255,765,255,765,420,930,420,930,0,765,0,765,165)))
g['5'] = glyph(930, outer(p(0,0,0,90,765,90,765,165,0,165,0,420,930,420,930,330,165,330,165,255,930,255,930,0)))
g['6'] = glyph(930, outer(p(0,0,0,420,930,420,930,330,165,330,165,255,930,255,930,0)), hole(165,90,765,165))
g['7'] = glyph(930, outer(p(0,330,0,420,930,420,930,330,425,0,190,0,695,330)))
g['8'] = glyph(930, rect(0,0,930,420), hole(165,255,765,330), hole(165,90,765,165))
g['9'] = glyph(930, outer(p(0,0,0,90,765,90,765,165,0,165,0,420,930,420,930,0)), hole(165,255,765,330))
g[' '] = glyph(410)
g['.'] = glyph(165,rect(0,0,165,90))
g[','] = glyph(165,outer(p(0,90,165,90,165,0,70,-92,0,-92,68,0,0,0)))
g[':'] = glyph(165,rect(0,0,165,90),rect(0,250,165,340))
g[';'] = glyph(165,outer(p(0,90,165,90,165,0,70,-92,0,-92,68,0,0,0)),rect(0,250,165,340))
g['!'] = glyph(165,rect(0,144,165,420),rect(0,0,165,90))
g['?'] = glyph(800,outer(p(0,330,0,420,800,420,800,174,482,174,482,141,317,141,317,264,635,264,635,330)),rect(317,0,482,90))
g['-'] = glyph(550,rect(0,167,550,257))
g['–'] = glyph(710,rect(0,167,710,257))
g['—'] = glyph(930,rect(0,167,930,257))
g['_'] = glyph(930,rect(0,-100,930,-15))
g['/'] = glyph(500,outer(p(0,0,330,420,500,420,170,0)))
g['\\'] = glyph(500,outer(p(0,420,170,420,500,0,330,0)))
g['+'] = glyph(570,outer(p(0,166,202,166,202,330,368,330,368,166,570,166,570,76,368,76,368,-88,202,-88,202,76,0,76)))
g['='] = glyph(570,rect(0,230,570,320),rect(0,80,570,170))
g['('] = glyph(350,outer(p(0,0,0,420,350,420,350,330,165,330,165,90,350,90,350,0)))
g[')'] = glyph(350,outer(p(0,0,0,90,185,90,185,330,0,330,0,420,350,420,350,0)))
g['['] = g['(']; g[']'] = g[')']
g['"'] = glyph(385,rect(0,260,165,420),rect(220,260,385,420))
g["'"] = glyph(165,rect(0,260,165,420))
g['’'] = g["'"]; g['‘'] = g["'"]; g['“'] = g['"']; g['”'] = g['"']
g['&'] = glyph(970,outer(p(0,0,0,245,165,245,165,420,775,420,775,195,470,195,760,90,805,90,805,175,970,175,970,0,0,0)),hole(330,285,610,330),inner(p(165,90,165,155,220,155,420,90)))
g['#'] = glyph(880,outer(p(0,65,0,155,170,155,205,255,0,255,0,345,235,345,260,420,410,420,385,345,610,345,635,420,785,420,760,345,880,345,880,255,730,255,695,155,880,155,880,65,665,65,643,0,493,0,515,65,290,65,268,0,118,0,140,65)),inner(p(320,155,545,155,580,255,355,255)))
g['%'] = glyph(960,rect(0,270,310,420),hole(90,310,220,380),outer(p(180,0,615,420,780,420,345,0)),rect(650,0,960,150),hole(740,40,870,110))
g['*'] = glyph(530,outer(p(0,145,155,230,0,315,87,391,190,325,190,420,340,420,340,325,443,391,530,315,375,230,530,145,443,69,340,135,340,40,190,40,190,135,87,69)))
g['@'] = glyph(1050,outer(p(0,0,0,420,1050,420,1050,145,280,145,280,290,845,290,845,330,165,330,165,90,1050,90,1050,0)),hole(445,195,885,240))
g['$'] = glyph(930,outer(p(0,0,0,90,385,90,385,165,0,165,0,420,385,420,385,490,545,490,545,420,930,420,930,330,545,330,545,255,930,255,930,0,545,0,545,-70,385,-70,385,0)),hole(165,255,385,330),hole(545,90,765,165))

# Separate square frame .notdef and a true space glyph.
notdef = glyph(700,rect(0,0,700,420),hole(100,90,600,330))
# Lowercase input intentionally uses the corresponding display capitals.
for c in 'abcdefghijklmnopqrstuvwxyz': g[c] = g[c.upper()]

# OpenType/TrueType binary serializer.
def pack(fmt,*xs): return struct.pack('>'+fmt,*xs)
def fixed(n): return round(n*65536)
def pad4(b): return b + b'\0'*(-len(b)%4)
def checksum(b): return sum(struct.unpack('>'+str(len(pad4(b))//4)+'I',pad4(b))) & 0xffffffff

def scaled(shape): return [(round((x+SB)*SCALE),round(y*SCALE)) for x,y in shape]

def glyf_data(entry):
    width, contours = entry
    if not contours: return b'',(0,0,0,0),0,0
    cs = [scaled(c) for c in contours]
    pts = [xy for c in cs for xy in c]
    xs,ys=zip(*pts); box=(min(xs),min(ys),max(xs),max(ys))
    ends=[]; n=0
    for c in cs: n+=len(c); ends.append(n-1)
    b=pack('hhhhh',len(cs),*box)+pack('H'*len(ends),*ends)+pack('H',0)
    b+=bytes([1]*len(pts))
    prev=0
    for x,y in pts: b+=pack('h',x-prev); prev=x
    prev=0
    for x,y in pts: b+=pack('h',y-prev); prev=y
    return pad4(b),box,len(pts),len(cs)

# One glyph per distinct character design; case aliases share glyph IDs.
entries=[notdef,g[' ']]
ids={' ':1}; canonical={}
for c in g:
    if c==' ': continue
    key=repr(g[c])
    if key not in canonical:
        canonical[key]=len(entries); entries.append(g[c])
    ids[c]=canonical[key]
ids['\u00a0']=1
all_glyf=b''; loca=[]; metrics=[]; bounds=[]; maxpts=maxcont=0
for entry in entries:
    loca.append(len(all_glyf))
    data,box,points,contours=glyf_data(entry)
    all_glyf+=data; bounds.append(box)
    adv=round((entry[0]+2*SB)*SCALE); lsb=box[0]
    if not entry[1]: adv=round(entry[0]*SCALE)
    metrics.append((adv,lsb)); maxpts=max(maxpts,points); maxcont=max(maxcont,contours)
loca.append(len(all_glyf))
N=len(entries)
# Format 4, one segment per Unicode point, plus reserved terminator.
cs=sorted((ord(k),v) for k,v in ids.items())+[(65535,0)]
s=len(cs); power=2**int(math.log2(s)); selector=int(math.log2(power))
sub=pack('HHHHHHH',4,16+8*s,0,2*s,2*power,selector,2*s-2*power)
sub+=pack('H'*s,*[c for c,i in cs])+pack('H',0)+pack('H'*s,*[c for c,i in cs])+pack('H'*s,*[(i-c)&65535 for c,i in cs])+pack('H'*s,*([0]*s))
cmap=pack('HH',0,2)+pack('HHI',0,3,20)+pack('HHI',3,1,20)+sub
xmin=min(b[0] for b in bounds); ymin=min(b[1] for b in bounds); xmax=max(b[2] for b in bounds); ymax=max(b[3] for b in bounds)
asc=850; desc=-200
head=pack('IIIIHHQQhhhhHHhhh',fixed(1),fixed(1),0,0x5F0F3CF5,3,1000,0,0,xmin,ymin,xmax,ymax,0,8,2,1,0)
rsbs=[adv-(b[2] if e[1] else 0) for (adv,lsb),b,e in zip(metrics,bounds,entries)]
hhea=pack('IhhhHhhhhhhhhhhhH',fixed(1),asc,desc,0,max(x[0] for x in metrics),min(x[1] for x in metrics),min(rsbs),max(b[2] for b in bounds),1,0,0,0,0,0,0,0,N)
maxp=pack('I'+'H'*14,fixed(1),N,maxpts,maxcont,0,0,2,0,0,0,0,0,0,0,0)
# Name records: Microsoft Unicode and Unicode platform entries.
names={0:'Copyright 2026 RTSG. Original geometric letterforms created for RTSG.',1:'RTSG Extended',2:'Regular',3:'RTSG Extended Regular 1.0',4:'RTSG Extended Regular',5:'Version 1.000',6:BASE,8:'RTSG',16:'RTSG Extended',17:'Regular'}
records=[]; strings=b''
for platform,encoding,language in [(0,3,0),(3,1,0x409)]:
    for nid,value in sorted(names.items()):
        data=value.encode('utf-16-be'); records.append(pack('HHHHHH',platform,encoding,language,nid,len(data),len(strings))); strings+=data
name=pack('HHH',0,len(records),6+12*len(records))+b''.join(records)+strings
# OS/2 v4, full 96 bytes; Unicode Latin-1 and general punctuation.
avg=round(sum(x[0] for x in metrics[1:])/max(1,len(metrics)-1))
os2=pack('HhHHHhhhhhhhhhhh',4,avg,400,9,0,650,600,0,100,650,600,0,400,60,280,0)+bytes([2,11,5,9,2,2,2,2,2,4])+pack('IIII',1,0,0,0)+b'RTSG'+pack('HHHhhhHHIIhhHHH',0x40,32,0x201D,asc,desc,0,asc,-desc,1,0,700,700,0,32,1)
post=pack('IihhIIIII',fixed(3),0,-100,55,0,0,0,0,0)
tables={'OS/2':os2,'cmap':cmap,'glyf':all_glyf,'head':head,'hhea':hhea,'hmtx':b''.join(pack('Hh',*m) for m in metrics),'loca':b''.join(pack('I',v) for v in loca),'maxp':maxp,'name':name,'post':post}
assert len(head)==54 and len(hhea)==36 and len(maxp)==32 and len(os2)==96, (len(head),len(hhea),len(maxp),len(os2))

def sfnt(t):
    keys=sorted(t); n=len(keys); pow2=2**int(math.log2(n)); hdr=pack('IHHHH',0x10000,n,16*pow2,int(math.log2(pow2)),16*n-16*pow2)
    offset=12+16*n; records=[]; data=b''; head_offset=0
    for k in keys:
        if k=='head': head_offset=offset
        b=t[k]; records.append(k.encode('ascii')+pack('III',checksum(b),offset,len(b))); data+=pad4(b); offset+=len(pad4(b))
    f=bytearray(hdr+b''.join(records)+data)
    adj=(0xB1B0AFBA-checksum(f))&0xffffffff
    f[head_offset+8:head_offset+12]=pack('I',adj)
    return bytes(f),adj

font,adj=sfnt(tables); assert checksum(font)==0xB1B0AFBA
(OUT/(BASE+'.ttf')).write_bytes(font)
# WOFF 1: the same validated TrueType tables, zlib compressed when worthwhile.
tables['head']=head[:8]+pack('I',adj)+head[12:]
keys=sorted(tables); offset=44+20*len(keys); records=[]; data=b''
for k in keys:
    b=tables[k]; z=zlib.compress(b,9); payload=z if len(z)<len(b) else b
    cks=checksum(head if k=='head' else b)
    records.append(k.encode()+pack('IIII',offset,len(payload),len(b),cks)); data+=pad4(payload); offset+=len(pad4(payload))
woff=pack('IIIHHIHHIIIII',0x774F4646,0x10000,offset,len(keys),0,len(font),1,0,0,0,0,0,0)+b''.join(records)+data
(OUT/(BASE+'.woff')).write_bytes(woff)
print(f'{N} glyphs, {len(ids)} mapped characters. TTF {len(font)} bytes, WOFF {len(woff)} bytes.')
