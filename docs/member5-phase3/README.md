# Member 5 - Phase III behavioural model

Open output/pdf/Member5_Behavioural_Model.pdf for the complete readable section. BEHAVIOURAL_MODEL.md is the editable report text. use-cases.json contains all nine use cases in structured form. diagrams/ contains three editable .puml sources plus tool-rendered .svg and .png exports. TRACEABILITY.md links requirements, use cases, figures, code and checks. DEMO_NOTES.md prepares the Member 5 explanation. verification/ holds real test results, a source hash, the extra service checks and verification notes.

This package was initially prepared and verified locally, then published on the mostafa-phase3-member5 review branch at the user's request. The PDF and verification logs describe the initial local preparation, before publication. Application source, original PDFs and the supplied project ZIP were not edited. The extracted reference project and node_modules are excluded from this repository package. To rerun service checks, extract the supplied ZIP under reference/ as described below.

G1-G4 in the report are actual unresolved implementation mismatches. Existing tests: 42/45 pass; extra service checks: 7/7 pass, including two defect characterization checks. This is not a claim that the whole project is compliant or demonstrated.

For report integration, insert the behavioural-model text, traceability and all three figure pages into the seven-person report. Update cross-reference numbering as needed. Do not submit this standalone Member 5 PDF as the team's combined a3_teamName.pdf. The team supplies actual cover identities and contribution/AI disclosures.

Regeneration: run tools/build_content.py, render diagrams with PlantUML 1.2025.2 (java -jar plantuml.jar -tsvg diagrams/*.puml and -tpng), then run tools/build_pdf.py using Python with reportlab, pypdf, Pillow and svglib. The initial authoring marker was completed before PDF authoring. No external diagram-rendering service receives the project contents.

Verification: from this directory run reference/Eat-From-Home-HK-main/backend/node_modules/.bin/tsx --test verification/check-behaviour.ts. The reference tree is excluded from the delivery ZIP; to reproduce elsewhere, extract the supplied project ZIP under reference/ and run npm ci --ignore-scripts in its backend. Existing suite command: npx tsx --test ord/order.test.ts dlv/dispatch.test.ts dlv/handoff.test.ts dash/dash.test.ts from that backend. The checked application sources were not patched.
