#!/usr/bin/env python3
"""Generate an ER-diagram SVG for the 5 core rain2 tables."""

# (label, type, tag)  tag in {PK, FK, UQ, NULL, ''}
TABLES = {
    "freelancer": {
        "color": "#2d6cdf",
        "cols": [
            ("id", "uuid", "PK"),
            ("email", "text", "UQ"),
            ("name", "text", ""),
            ("api_key_hash", "text", ""),
            ("created_at", "timestamptz", ""),
        ],
    },
    "client": {
        "color": "#6a4ddb",
        "cols": [
            ("id", "uuid", "PK"),
            ("freelancer_id", "uuid", "FK"),
            ("email", "text", "UQ"),
            ("name", "text", ""),
            ("api_key_hash", "text", ""),
            ("created_at", "timestamptz", ""),
        ],
    },
    "project": {
        "color": "#18935b",
        "cols": [
            ("id", "uuid", "PK"),
            ("freelancer_id", "uuid", "FK"),
            ("client_id", "uuid", "FK"),
            ("name", "text", ""),
            ("description", "text", "NULL"),
            ("date_started", "date", "NULL"),
            ("estimated_amount", "numeric(18,2)", "NULL"),
            ("not_to_exceed_amount", "numeric(18,2)", "NULL"),
            ("created_at", "timestamptz", ""),
        ],
    },
    "invoice": {
        "color": "#c2700e",
        "cols": [
            ("id", "uuid", "PK"),
            ("project_id", "uuid", "FK"),
            ("status", "text", ""),
            ("invoice_date", "date", ""),
            ("tax_rate", "numeric(6,4)", ""),
            ("line_items", "jsonb", ""),
            ("created_at", "timestamptz", ""),
            ("updated_at", "timestamptz", ""),
        ],
    },
    "payment": {
        "color": "#b5295b",
        "cols": [
            ("id", "uuid", "PK"),
            ("project_id", "uuid", "FK"),
            ("provider", "text", ""),
            ("method", "text", ""),
            ("amount", "numeric(18,2)", ""),
            ("currency", "text", ""),
            ("provider_event_id", "text", "UQ"),
            ("tx_hash", "text", "NULL"),
            ("received_at", "timestamptz", ""),
        ],
    },
}

W = 250          # table width
HEAD = 32        # header height
ROW = 24         # row height

# top-left positions (x, y)
POS = {
    "freelancer": (40, 40),
    "client":     (40, 280),
    "project":    (390, 150),
    "invoice":    (740, 40),
    "payment":    (740, 330),
}

TAG_COLOR = {"PK": "#b8860b", "FK": "#2d6cdf", "UQ": "#9333a8", "NULL": "#9aa0a6"}


def table_box(name):
    x, y = POS[name]
    h = HEAD + ROW * len(TABLES[name]["cols"])
    return x, y, W, h


def render_table(name):
    x, y, w, h = table_box(name)
    data = TABLES[name]
    color = data["color"]
    out = []
    out.append(f'<g>')
    # shadow + outer box
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
               f'fill="#ffffff" stroke="{color}" stroke-width="1.5" filter="url(#shadow)"/>')
    # header
    out.append(f'<path d="M{x},{y+10} a10,10 0 0 1 10,-10 h{w-20} a10,10 0 0 1 10,10 v{HEAD-10} h{-w} z" fill="{color}"/>')
    out.append(f'<text x="{x+w/2}" y="{y+HEAD/2+1}" text-anchor="middle" '
               f'dominant-baseline="middle" font-family="Segoe UI, system-ui, sans-serif" '
               f'font-size="15" font-weight="700" fill="#ffffff">{name}</text>')
    # rows
    for i, (label, typ, tag) in enumerate(data["cols"]):
        ry = y + HEAD + i * ROW
        if i % 2 == 1:
            out.append(f'<rect x="{x}" y="{ry}" width="{w}" height="{ROW}" fill="#f7f8fa"/>')
        tcy = ry + ROW / 2 + 1
        weight = "700" if tag == "PK" else "400"
        deco = ' text-decoration="underline"' if tag in ("PK", "UQ") else ""
        out.append(f'<text x="{x+12}" y="{tcy}" dominant-baseline="middle" '
                   f'font-family="Segoe UI, system-ui, sans-serif" font-size="12.5" '
                   f'font-weight="{weight}" fill="#1a1a1a"{deco}>{label}</text>')
        # type (right aligned, leaving room for tag chip)
        chip_w = 0
        if tag:
            chip_w = 30
            cx = x + w - 12 - 26
            out.append(f'<rect x="{cx}" y="{ry+4}" width="26" height="{ROW-8}" rx="3" '
                       f'fill="{TAG_COLOR[tag]}" fill-opacity="0.10" stroke="{TAG_COLOR[tag]}" stroke-width="0.8"/>')
            out.append(f'<text x="{cx+13}" y="{tcy}" text-anchor="middle" dominant-baseline="middle" '
                       f'font-family="Segoe UI, system-ui, sans-serif" font-size="9" font-weight="700" '
                       f'fill="{TAG_COLOR[tag]}">{tag}</text>')
        out.append(f'<text x="{x+w-12-chip_w-6}" y="{tcy}" text-anchor="end" dominant-baseline="middle" '
                   f'font-family="Consolas, monospace" font-size="10.5" fill="#6a7280">{typ}</text>')
        # divider line under header / between header and first row
        if i == 0:
            out.append(f'<line x1="{x}" y1="{ry}" x2="{x+w}" y2="{ry}" stroke="{color}" stroke-width="1"/>')
    out.append('</g>')
    return "\n".join(out)


def edge_left(name, row=None):
    x, y, w, h = table_box(name)
    cy = y + h / 2 if row is None else y + HEAD + row * ROW + ROW / 2
    return x, cy


def edge_right(name, row=None):
    x, y, w, h = table_box(name)
    cy = y + h / 2 if row is None else y + HEAD + row * ROW + ROW / 2
    return x + w, cy


def relationship(p_x, p_y, c_x, c_y, label):
    """Orthogonal elbow from parent (one) to child (many)."""
    midx = (p_x + c_x) / 2
    path = f'M{p_x},{p_y} H{midx} V{c_y} H{c_x}'
    out = [f'<path d="{path}" fill="none" stroke="#8a93a0" stroke-width="1.6" '
           f'marker-start="url(#one)" marker-end="url(#many)"/>']
    # label near midpoint
    out.append(f'<rect x="{midx-9}" y="{(p_y+c_y)/2-9}" width="18" height="18" rx="9" fill="#ffffff" stroke="#8a93a0" stroke-width="1"/>')
    out.append(f'<text x="{midx}" y="{(p_y+c_y)/2+1}" text-anchor="middle" dominant-baseline="middle" '
               f'font-family="Segoe UI, system-ui, sans-serif" font-size="10" font-weight="700" fill="#5a6470">1·N</text>')
    return "\n".join(out)


CANVAS_W, CANVAS_H = 1020, 600

parts = []
parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{CANVAS_W}" height="{CANVAS_H}" '
             f'viewBox="0 0 {CANVAS_W} {CANVAS_H}" font-family="Segoe UI, system-ui, sans-serif">')
parts.append('''<defs>
  <filter id="shadow" x="-10%" y="-10%" width="120%" height="125%">
    <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#1a1a1a" flood-opacity="0.14"/>
  </filter>
  <marker id="many" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="13" markerHeight="13" orient="auto">
    <path d="M13,7 L1,1 M13,7 L1,7 M13,7 L1,13" fill="none" stroke="#5a6470" stroke-width="1.4"/>
  </marker>
  <marker id="one" viewBox="0 0 14 14" refX="1" refY="7" markerWidth="13" markerHeight="13" orient="auto">
    <path d="M6,2 L6,12" fill="none" stroke="#5a6470" stroke-width="1.6"/>
  </marker>
  <marker id="arrow" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="10" markerHeight="10" orient="auto">
    <path d="M1,1 L10,6 L1,11 z" fill="#5a6470"/>
  </marker>
</defs>''')
parts.append(f'<rect x="0" y="0" width="{CANVAS_W}" height="{CANVAS_H}" fill="#fbfcfd"/>')
parts.append(f'<text x="{CANVAS_W/2}" y="28" text-anchor="middle" font-size="18" font-weight="700" '
             f'fill="#1a1a1a">rain2 — Data Model (5 tables)</text>')

# relationships first (under boxes)
# freelancer 1—N client  (freelancer.id -> client.freelancer_id), route on the far left
fx, fy = edge_left("freelancer", row=0)
cx, cy = edge_left("client", row=1)
gutter = 22
parts.append(
    f'<path d="M{fx},{fy} H{gutter} V{cy} H{cx}" fill="none" stroke="#8a93a0" stroke-width="1.6" '
    f'marker-start="url(#one)" marker-end="url(#many)"/>'
    f'<rect x="{gutter-9}" y="{(fy+cy)/2-9}" width="18" height="18" rx="9" fill="#fff" stroke="#8a93a0"/>'
    f'<text x="{gutter}" y="{(fy+cy)/2+1}" text-anchor="middle" dominant-baseline="middle" '
    f'font-size="10" font-weight="700" fill="#5a6470">1·N</text>')

# freelancer 1—N project (freelancer.id -> project.freelancer_id)
px, py = edge_right("freelancer", row=0)
qx, qy = edge_left("project", row=1)
parts.append(relationship(px, py, qx, qy, "1·N"))

# project 1—1 client (project.client_id -> client.id), arrow points to client
sx, sy = edge_left("project", row=2)     # start: project.client_id
ex, ey = edge_right("client", row=0)     # end:   client.id
midx = (sx + ex) / 2
parts.append(
    f'<path d="M{sx},{sy} H{midx} V{ey} H{ex}" fill="none" stroke="#8a93a0" stroke-width="1.6" '
    f'marker-end="url(#arrow)"/>'
    f'<rect x="{midx-9}" y="{(sy+ey)/2-9}" width="18" height="18" rx="9" fill="#fff" stroke="#8a93a0"/>'
    f'<text x="{midx}" y="{(sy+ey)/2+1}" text-anchor="middle" dominant-baseline="middle" '
    f'font-size="10" font-weight="700" fill="#5a6470">1·1</text>')

# project 1—N invoice
px, py = edge_right("project", row=0)
qx, qy = edge_left("invoice", row=1)
parts.append(relationship(px, py, qx, qy, "1·N"))

# project 1—N payment
px, py = edge_right("project", row=8)
qx, qy = edge_left("payment", row=1)
parts.append(relationship(px, py, qx, qy, "1·N"))

# tables on top
for name in TABLES:
    parts.append(render_table(name))

# legend
ly = CANVAS_H - 26
legend = [("PK", "primary key"), ("FK", "foreign key"), ("UQ", "unique"), ("NULL", "nullable")]
lx = 40
parts.append(f'<text x="{lx}" y="{ly+1}" dominant-baseline="middle" font-size="11" font-weight="700" fill="#6a7280">Legend:</text>')
lx += 60
for tag, desc in legend:
    parts.append(f'<rect x="{lx}" y="{ly-8}" width="26" height="16" rx="3" fill="{TAG_COLOR[tag]}" fill-opacity="0.10" stroke="{TAG_COLOR[tag]}" stroke-width="0.8"/>')
    parts.append(f'<text x="{lx+13}" y="{ly+1}" text-anchor="middle" dominant-baseline="middle" font-size="9" font-weight="700" fill="{TAG_COLOR[tag]}">{tag}</text>')
    parts.append(f'<text x="{lx+32}" y="{ly+1}" dominant-baseline="middle" font-size="11" fill="#6a7280">{desc}</text>')
    lx += 32 + 9 * len(desc) + 28

parts.append('</svg>')

with open("docs/data-model.svg", "w", encoding="utf-8") as f:
    f.write("\n".join(parts))
print("wrote docs/data-model.svg")
