from pathlib import Path
import json, re, sys
from xml.sax.saxutils import escape
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, KeepTogether
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from pypdf import PdfReader, PdfWriter

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/pdf'; OUT.mkdir(parents=True,exist_ok=True)
TMP=ROOT/'tmp/pdfs'; TMP.mkdir(parents=True,exist_ok=True)
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='BodyP5',fontName='Helvetica',fontSize=9.5,leading=12.5,spaceAfter=6,textColor=colors.HexColor('#263643')))
styles.add(ParagraphStyle(name='CaseP5',parent=styles['BodyP5'],fontSize=9.1,leading=11.8,spaceAfter=4.2))
styles.add(ParagraphStyle(name='TinyP5',parent=styles['BodyP5'],fontSize=7.8,leading=10,spaceAfter=4))
styles.add(ParagraphStyle(name='H1P5',fontName='Helvetica-Bold',fontSize=21,leading=25,spaceBefore=5,spaceAfter=12,textColor=colors.HexColor('#15556B')))
styles.add(ParagraphStyle(name='H2P5',fontName='Helvetica-Bold',fontSize=13,leading=17,spaceBefore=12,spaceAfter=7,textColor=colors.HexColor('#15556B')))
styles.add(ParagraphStyle(name='CoverP5',fontName='Helvetica-Bold',fontSize=36,leading=40,textColor=colors.HexColor('#15556B'),spaceAfter=18))
def clean(s):
    return s.replace('\u2013','-').replace('\u2014','-').replace('\u2019',"'").replace('\u201c','"').replace('\u201d','"')
def markup(s):
    s=escape(clean(s)).replace('&lt;br/&gt;', '<br/>')
    return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',s)
def p(s,style='BodyP5'):return Paragraph(markup(s),styles[style])
def footer(c,doc):
    w,h=A4;c.saveState();c.setStrokeColor(colors.HexColor('#C8DDE3'));c.line(42,h-32,w-42,h-32)
    c.setFont('Helvetica',8);c.setFillColor(colors.HexColor('#55717D'));c.drawString(42,h-24,'LECHEF  /  PHASE III  /  MEMBER 5')
    c.drawString(42,25,'AI-generated working draft | source-reviewed, local only');c.drawRightString(w-42,25,str(doc.page));c.restoreState()
story=[Spacer(1,95),p('Behavioural<br/>Model','CoverP5'),p('Member 5 | LeChef','H1P5'),p('SOEN 343 - Software Architecture and Design<br/>Phase III | 13 November 2026'),Spacer(1,24)]
for x in ['9 Appendix B use cases','2 UML activity diagrams','1 continuation sequence diagram','Requirement-to-code traceability and verification evidence']:story.append(p(x,'H2P5'))
story += [Spacer(1,35),p('Prepared from the supplied requirements and local project ZIP. This is the Member 5 section, not the combined team submission. No remote GitHub changes were made.'),p('The assignment requires Limited AI Use and student ownership of substantive work. Review, reason through and substantively revise this generated draft before submission. Actual implementation gaps are disclosed.'),PageBreak()]
story.append(p('Contents','H1P5'))
for x in ['1. Basis and model conventions','2. Appendix B use cases: UC-DLV-01 to UC-DLV-04; UC-PRC-01 to UC-PRC-05','3. Diagram commentary','4. Pricing evidence','5. Verification and implementation gaps','6. Integration and honest attribution','7. Sources','8. Requirement-to-code traceability','Appendix: Figure B1 Order activity; B2 Courier activity; B3 continuation sequence']:
    story.append(p(x,'H2P5'))
story += [Spacer(1,20),p('Reading the figures: the three appended diagram pages use larger page sizes to retain legible labels. They are vector drawings and can be zoomed. Editable PlantUML and SVG/PNG exports are supplied.'),PageBreak()]

md=(ROOT/'BEHAVIOURAL_MODEL.md').read_text()
intro=md.split('## 1. Basis and model conventions\n',1)[1].split('## 2.',1)[0]
story.append(p('1. Basis and model conventions','H1P5'))
for para in intro.strip().split('\n\n'):story.append(p(para))
story.append(PageBreak())
cases=json.loads((ROOT/'use-cases.json').read_text())
for index,c in enumerate(cases):
    story.append(p('2. Appendix B use cases' if index==0 else 'Appendix B use cases - continued','TinyP5'))
    story.append(p(c['id']+' | '+c['title'],'H2P5'))
    for label,key in [('ID','id'),('Title','title'),('Description','description'),('Primary Actor','actor'),('Preconditions','pre'),('Postconditions','post'),('Inputs','inputs'),('Outputs','outputs')]:
        story.append(p(f'**{label}:** {c[key]}','CaseP5'))
    story.append(p('**Main Success Scenario:**','CaseP5'))
    for i,s in enumerate(c['steps'],1):story.append(p(f'{i}. {s}','CaseP5'))
    story.append(p('**Extensions and guards:**','CaseP5'))
    for s in c['alts']:story.append(p('- '+s,'CaseP5'))
    story.append(p(f"**Traceability:** {c['req']}; Figures {c['fig']}. {c['code']}. Checks: {c['tests']}.",'TinyP5'))
    story.append(PageBreak())
tail='## 3.'+md.split('## 3.',1)[1]
for section in re.split(r'(?=^## )',tail,flags=re.M):
    if not section.strip():continue
    lines=section.strip().split('\n\n');story.append(p(lines[0][3:],'H1P5'))
    for para in lines[1:]:story.append(p(para))
    story.append(PageBreak())
story.append(p('8. Requirement-to-code traceability','H1P5'))
story.append(p('Source locations refer to the reviewed ZIP. Checks beginning P5 are local verification/check-behaviour.ts checks. Other test files are under backend/. Figures B1-B3 are appended. G1-G4 qualify the implementation claims.'))
rows=[[p(x,'TinyP5') for x in ['Requirement / use case','Figures','Implementation entry points','Evidence']]]
for c in cases:
    rows.append([p(c['req']+'<br/>'+c['id'],'TinyP5'),p(c['fig'],'TinyP5'),p(c['code'],'TinyP5'),p(c['tests'],'TinyP5')])
table=Table(rows,colWidths=[83,40,245,143],repeatRows=1,hAlign='LEFT')
table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#E5F0F4')),('VALIGN',(0,0),(-1,-1),'TOP'),('LINEBELOW',(0,0),(-1,0),1,colors.HexColor('#15556B')),('LINEBELOW',(0,1),(-1,-1),.35,colors.HexColor('#D0DCE1')),('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),5)]))
story += [table,Spacer(1,10),p('Supporting ORD/REG/DASH mappings and verification qualifications are provided in TRACEABILITY.md. ORD state guards are in order-states.ts; event IDs in event-log.ts; authentication is the server.ts /api middleware.'),'']
story=[x for x in story if x!='']
doc=SimpleDocTemplate(str(TMP/'text.pdf'),pagesize=A4,rightMargin=42,leftMargin=42,topMargin=48,bottomMargin=43,title='LeChef - Member 5 Behavioural Model',author='Member 5 working package - AI-assisted draft')
doc.build(story,onFirstPage=footer,onLaterPages=footer)

# Retain vector text and arrows in the diagram appendix instead of rasterizing labels.
try:
    from svglib.svglib import svg2rlg
    from reportlab.graphics import renderPDF
except ImportError:
    sys.path.insert(0,'/tmp/member5-tools/python')
    from svglib.svglib import svg2rlg
    from reportlab.graphics import renderPDF
diagram_files=[]
for stem in ['B1-order-activity','B2-courier-activity','B3-ready-to-summary-sequence']:
    drawing=svg2rlg(str(ROOT/'diagrams'/f'{stem}.svg'))
    # 0.78 points per SVG pixel keeps the native 14px labels around 11pt.
    # These are deliberate poster/scroll pages; no tiny print-size downscaling.
    scale=.78; w=drawing.width*scale+64;h=drawing.height*scale+85
    drawing.scale(scale,scale)
    dest=TMP/f'{stem}.pdf';c=canvas.Canvas(str(dest),pagesize=(w,h))
    c.setTitle(stem);c.setFillColor(colors.HexColor('#15556B'));c.setFont('Helvetica-Bold',11)
    c.drawString(32,h-23,'LECHEF / MEMBER 5 / TOOL-RENDERED UML')
    renderPDF.draw(drawing,c,32,45)
    c.setFont('Helvetica',9);c.setFillColor(colors.HexColor('#55717D'))
    c.drawString(32,20,'Editable source: diagrams/'+stem+'.puml | Reviewed ZIP behaviour; gaps G1-G4 in report')
    c.save();diagram_files.append(dest)
writer=PdfWriter()
for f in [TMP/'text.pdf']+diagram_files:writer.append(str(f))
writer.add_metadata({'/Title':'LeChef - Member 5 Behavioural Model','/Subject':'Nine use cases, three UML diagrams, traceability and local verification','/Author':'AI-generated working draft for student review'})
dest=OUT/'Member5_Behavioural_Model.pdf'
with dest.open('wb') as f:writer.write(f)
print(f'Created {dest}; {len(PdfReader(dest).pages)} pages')
