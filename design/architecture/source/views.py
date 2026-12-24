"""
views.py - content and layout of the Mingrove architecture figures.

Edit labels here. Every coordinate is in points (1 pt = 1/72 in). The expanded
view is 800 pt (282 mm) wide; with its header it fits an A4 landscape page at
about 97 %. The slide variant drops the header (close to 16:10).

Built on the DT-DPP figure pipeline (diagram.py, fonts.py, render.py).
"""
import tokens
from diagram import Diagram, Icon, Line, Style, METRICS

# ----------------------------------------------------------------------------- palette
# Every colour comes from the interface's tokens (styles/globals.css, light theme), read
# by tokens.py: ink and secondary text, white cards with hairline borders, the "Tidewater"
# primary green (I-15), the four avatar tones, the coral accent and the dark panel. Fills
# and borders without a token are mixed from them. No colour is picked here by hand.
T = tokens.light()


def _tone(prefix, fg, soft, strong=None):
    """A colour family as the interface's avatars use it: `fg` on its `soft` fill, plus tints.

    7 text and icons, 6 lines and arrows, 3 and 2 borders, 1 the soft fill, 0 a paler fill.
    """
    return {f"{prefix}7": fg, f"{prefix}6": strong or tokens.lighten(fg, 0.12),
            f"{prefix}3": tokens.mix(fg, soft, 0.30), f"{prefix}2": tokens.mix(fg, soft, 0.10),
            f"{prefix}1": soft, f"{prefix}0": tokens.mix(soft, T["surface"], 0.45)}


C = dict(
    ink=T["text"], ink2=T["nav-text"], ink3=T["text-secondary"], ink4=T["text-faint"],
    rule=T["line"], rule2=T["divider"], white=T["surface"],
    on_primary=T["on-primary"], on_accent=T["on-accent"],
    navy=T["text"], navy2=T["nav-text"], navy1=T["segment-bg"], navy0=T["surface-muted"],
    # primary green and avatar tone 1: the web container, routes, transactions, V2
    **_tone("eg", T["primary"], T["primary-soft"], strong=T["banner-line"]),
    # object storage shares the primary green
    **_tone("cy", T["primary"], T["primary-soft"], strong=T["primary"]),
    # live updates: the success green, a step brighter for the arrow
    **_tone("emer", T["success"], T["primary-soft"], strong=tokens.lighten(T["success"], 0.09)),
    # avatar tone 2: people, data and repositories
    **_tone("blue", T["tone-2"], T["tone-2-bg"]),
    # avatar tone 4: identity, accounts and staff
    **_tone("vio", T["tone-4"], T["tone-4-bg"], strong=tokens.lighten(T["tone-4"], 0.10)),
    **_tone("teal", T["tone-4"], T["tone-4-bg"], strong=tokens.lighten(T["tone-4"], 0.10)),
    # avatar tone 3: background work and email
    **_tone("amb", T["tone-3"], T["tone-3-bg"]),
    # the coral accent: privacy and recovery (text a step darker than the accent)
    **_tone("plum", tokens.lighten(T["accent"], -0.08), T["accent-soft"], strong=T["accent"]),
    # neutrals: navigation text, control border, segment grey, muted surface
    sl7=T["nav-text"], sl6=T["control-border"], sl3=tokens.mix(T["control-border"], T["segment-bg"], 0.35),
    sl2=tokens.mix(T["control-border"], T["segment-bg"], 0.15), sl1=T["segment-bg"], sl0=T["surface-muted"],
    # the dark panel: the interface's community card and sign-in panel
    panel=T["panel"], panel_tile=T["panel-tile"], panel_text=T["panel-text"], panel_muted=T["panel-muted"],
    panel_accent=T["panel-accent"],
)

# connector styles: colour, dash
HTTPS = (C["navy2"], None)
SQL = (C["blue6"], None)
S3 = (C["cy6"], None)
JOB = (C["amb6"], (2.4, 1.7))
RECOVERY = (C["plum6"], (2.4, 1.7))
LIVE = (C["emer6"], (2.4, 1.7))
LOGS = (C["ink4"], (0.7, 1.5))

# ----------------------------------------------------------------------------- type scale
NAME = 7.4      # component names
DESC = 6.3      # descriptions, arrow labels
CHIP = 6.2      # chips, record lists, legend
CAPS = 6.2      # section labels (bold caps, tracked)


def name(t, size=NAME, color=C["ink"], weight=700):
    """Names and titles: Bricolage Grotesque, as the interface's card titles."""
    return Line(t, Style(size, weight, color, lh=round(size * 1.2, 2), family="heading"))


def desc(t, size=DESC, color=C["ink3"], weight=400):
    return Line(t, Style(size, weight, color, lh=round(size * 1.22, 2)))


def caps(t, color, size=CAPS):
    """Section labels: the interface's eyebrow style (tracked capitals)."""
    return Line(t, Style(size, 600, color, tracking=0.08, upper=True, lh=round(size * 1.22, 2)))


def flowtxt(t, color=C["ink2"], size=DESC, weight=500):
    return Line(t, Style(size, weight, color, lh=round(size * 1.22, 2)))


def ibadge(name_, color, fill, size=13.0, glyph=8.6, stroke=None, round_=False):
    return Icon(name_, glyph, color, badge=fill, badge_size=size, badge_stroke=stroke, badge_round=round_)


# ----------------------------------------------------------------------------- helpers
class Kit:
    """Recurring compositions (section titles, chips, numbered flow labels, V2 tags)."""

    def __init__(self, d: Diagram):
        self.d = d

    def section(self, id, x, y, text, color, group=""):
        """A coloured dot and an eyebrow label, as the interface's section labels; (x, y) = top-left."""
        ln = caps(text, C["ink3"])
        sq = 3.4
        self.d.band(f"{id}-key", x, y + (ln.style.line_h - sq) / 2, sq, sq, fill=color, rx=sq / 2, group=group)
        return self.d.label(id, x + sq + 2.6, y, [ln], group=group)

    def chip(self, id, x, y, text, color, fill, stroke, h=9.6, padx=4.6, weight=500, group="", size=CHIP):
        """A pill, as the interface's tabs and chips."""
        ln = Line(text, Style(size, weight, color, lh=round(size * 1.2, 2)))
        w = ln.width() + 2 * padx
        self.d.card(id, x, y, w, h, [ln], fill=fill, stroke=stroke, sw=0.5, rx=h / 2, pad=0, padx=padx,
                    group=group)
        return w

    @staticmethod
    def chip_w(text, padx=4.6, weight=500, size=CHIP):
        return METRICS.width(text, size, weight) + 2 * padx

    V2_STYLE = Style(5.4, 700, C["eg7"], tracking=0.04, lh=6.4)

    @classmethod
    def v2_w(cls):
        return METRICS.width("V2", cls.V2_STYLE.size, 700, cls.V2_STYLE.tracking) + 5.2

    def v2(self, id, x, y, group=""):
        """Small 'V2' tag: the element arrives in release 2.0."""
        w = self.v2_w()
        self.d.card(id, x, y, w, 7.6, [Line("V2", self.V2_STYLE)], fill=C["eg1"], stroke=None, sw=0,
                    rx=3.8, pad=0, padx=2.6, group=group, title="Added in release 2.0")
        return w

    HOSTED_STYLE = Style(5.4, 700, C["ink3"], tracking=0.06, lh=6.4)

    @classmethod
    def hosted_w(cls):
        return METRICS.width("HOSTED", cls.HOSTED_STYLE.size, 700, cls.HOSTED_STYLE.tracking) + 5.2

    def hosted(self, id, x, y, group=""):
        """Small 'HOSTED' tag: only in the reference deployment, which is not provisioned."""
        w = self.hosted_w()
        self.d.card(id, x, y, w, 7.6, [Line("HOSTED", self.HOSTED_STYLE)], fill=C["sl1"], stroke=None,
                    sw=0, rx=3.8, pad=0, padx=2.6, group=group,
                    title="Reference deployment only: not provisioned (no hosted deployment)")
        return w

    def flow_label(self, id, num, color, x, y, lines, align="left", group="", r=4.2, halo=False):
        """Numbered badge + text block. (x, y) = top-left (align left), top-centre (center),
        or top-right (right) of the whole composition."""
        bd = 2 * r
        gap = 2.4
        tw = max(l.width() for l in lines)
        total = bd + gap + tw
        left = {"left": x, "center": x - total / 2, "right": x - total}[align]
        first_h = lines[0].style.line_h
        self.d.badge(f"{id}-n", left + r, y + first_h / 2, num, color, r=r, group=group)
        self.d.label(id, left + bd + gap, y, lines, group=group, halo=halo)
        return left, total


def draw_header(d: Diagram, title: str, subtitle: str, W: float):
    g = "header"
    tsize = 12.0
    bx, by, bs = 10.0, 9.0, 23.0
    d.glyph("logo-mark", bx, by, Icon("mingrove", 15.5, C["on_primary"], badge=C["eg7"], badge_size=bs), group=g)
    tx = bx + bs + 8
    d.label("title", tx, by - 0.5, [Line(title, Style(tsize, 800, C["ink"], lh=round(tsize * 1.2, 2), family="heading"))],
            group=g)
    d.label("subtitle", tx, by + tsize * 1.2 + 1.5, [desc(subtitle, size=7.0, color=C["ink3"])], group=g)
    ln = Line("V1 + V2 · as built · runs locally", Style(6.0, 700, C["eg7"], tracking=0.08, upper=True, lh=7.2))
    tw = ln.width() + 13
    d.card("tag-scope", W - 10 - tw, by + bs / 2 - 6.25, tw, 12.5, [ln], fill=C["eg1"], stroke=None,
           sw=0, rx=6.25, pad=0, padx=6.5, group=g,
           title="Both releases as built. Mingrove runs locally with Docker Compose; the VM, Caddy and hosted "
                 "services are the reference design for a future deployment and are not provisioned")
    rule_y = by + bs + 7.5
    d.band("header-rule", 10, rule_y, W - 20, 0.6, fill=C["rule"], rx=0, group=g)
    return rule_y + 8.5


# ----------------------------------------------------------------------------- expanded figure
def build_expanded(header: bool = True) -> Diagram:
    """Detailed view: an A4-landscape appendix page (with header) or a slide (without)."""
    W = 800.0
    d = Diagram("mingrove-expanded" if header else "mingrove-expanded-slide", W, 100,
                "Mingrove system architecture, expanded view",
                "Members and staff use the Mingrove web client. The stack runs under Docker Compose on the "
                "owner's computer, with SeaweedFS for object storage and Mailpit for email; a one-shot migrate "
                "container applies migrations first. In the Next.js web container every API route passes a typed "
                "wrapper and an auth gate before a service runs one READ COMMITTED transaction with a fixed lock "
                "order; the change, its privacy journal entry and any job rows commit together in PostgreSQL. A "
                "worker built from the same image claims jobs, sends email, builds exports, ships the privacy "
                "journal and refreshes statistics. Items marked hosted (Caddy, monitoring, WAL-G backups and the "
                "restore runbook) belong to the reference deployment, which is not provisioned.")
    k = Kit(d)
    y0 = draw_header(d, "Mingrove System Architecture: Expanded View",
                     "Request path, module responsibilities, data ownership, background work and "
                     "privacy-aware restore", W) if header else 10.0

    # ------------------------------------------------------------------ grid
    VX0, VX1 = 10.0, 556.0               # Linux VM boundary
    WX0, WX1 = 18.0, 548.0               # web container
    IX0, IX1 = 26.0, 540.0               # web content edges
    TG = 8.0
    TW = (IX1 - IX0 - 4 * TG) / 5        # module tile width
    cols = [IX0 + i * (TW + TG) for i in range(5)]
    ccx = [c + TW / 2 for c in cols]
    CX0, CX1 = 580.0, 790.0              # managed services column
    PX1 = 262.0                          # postgres right edge
    KX0 = 292.0                          # worker left edge

    yBr0, yBr1 = y0 + 11, y0 + 61        # browser
    yV0 = y0 + 75                        # VM top
    yCad0, yCad1 = yV0 + 15, yV0 + 29    # caddy strip
    yW0 = yV0 + 37                       # web top
    yA0, yA1 = yW0 + 19, yW0 + 41        # API and auth strips
    yL1 = yA1 + 4.5                      # lane 1 label
    yT10, yT11 = yL1 + 9, yL1 + 53       # tiles, row 1
    yL2 = yT11 + 4.5
    yT20, yT21 = yL2 + 9, yL2 + 53       # tiles, row 2
    yB0, yB1 = yT21 + 7.5, yT21 + 35.5   # transaction and repository strips
    yW1 = yB1 + 7.5                      # web bottom
    yR0, yR1 = yW1 + 18, yW1 + 96        # postgres and worker
    yV1 = yR1 + 7.5                      # VM bottom
    yZ0, yZ1 = yV1 + 11, yV1 + 71        # recovery row
    ym1, ym2 = (yT10 + yT11) / 2, (yT20 + yT21) / 2

    # ------------------------------------------------------------------ users & presentation
    g = "presentation"
    k.section("sec-users", 10, y0, "Users & presentation", C["blue7"], group=g)
    d.card("people", 10, yBr0, 52, yBr1 - yBr0,
           [name("Members,", size=7.0), name("moderators,", size=7.0), name("admins", size=7.0)],
           icon=ibadge("users-round", C["blue7"], C["blue1"], size=17, glyph=10, round_=True),
           fill=None, stroke=None, pad=0.5, gap=3, group=g,
           title="People: members, plus moderators and administrators with staff capabilities")
    FX0, FX1 = 74.0, WX1
    d.band("browser-frame-bg", FX0, yBr0, FX1 - FX0, yBr1 - yBr0, fill=C["white"], rx=9, group=g, shadow=True)
    d.band("browser-bar", FX0, yBr0, FX1 - FX0, 11.2, fill=C["sl0"], rx=9, group=g)
    d.band("browser-bar-flat", FX0, yBr0 + 6.5, FX1 - FX0, 4.7, fill=C["sl0"], rx=0, group=g)
    d.band("browser-bar-rule", FX0, yBr0 + 10.9, FX1 - FX0, 0.5, fill=C["rule"], rx=0, group=g)
    d.band("browser-frame", FX0, yBr0, FX1 - FX0, yBr1 - yBr0, fill=None, stroke=C["rule"], sw=0.7, rx=9,
           group=g, title="Web browser")
    for i in range(3):
        d.dot(f"browser-dot-{i}", FX0 + 7.5 + i * 4.6, yBr0 + 5.6, 1.35, C["sl3"], group=g)
    d.label("browser-label", FX0 + 22, yBr0 + 1.9, [desc("Web browser", size=6.0, color=C["ink4"])], group=g)
    d.label("browser-tech", FX1 - 7, yBr0 + 1.9,
            [desc("React 19 pages · TanStack Query · verified SessionProvider · Tidewater design, light and dark",
                  size=6.0, color=C["ink4"])],
            halign="right", group=g)
    mid = (FX0 + FX1) / 2
    hdr = name("Mingrove web client")
    hw = 11 + 3.5 + hdr.width()
    d.card("client", mid - hw / 2 - 2, yBr0 + 13.2, hw + 4, 13, [hdr],
           icon=ibadge("layout-dashboard", C["blue7"], C["blue1"], size=11, glyph=7.2, round_=True),
           layout="left", fill=None, stroke=None, pad=1, padx=2, gap=3.5, group=g,
           title="Pages Router client: pages, components and server state")
    chip = (C["ink2"], C["sl1"], None)
    v1 = ["Feed", "Post & replies", "Profiles", "People", "Statistics", "Account & privacy", "Safety",
          "Staff console"]
    ws = [Kit.chip_w(t) for t in v1]
    gap = 3.2
    x = mid - (sum(ws) + gap * (len(ws) - 1)) / 2
    for i, (t, w) in enumerate(zip(v1, ws)):
        k.chip(f"feature-{i}", x, yBr0 + 28.0, t, *chip, group=g)
        x += w + gap
    v2 = ["Notifications", "Search", "Bookmarks", "Analytics"]
    ws2 = [Kit.chip_w(t) for t in v2]
    tagw = Kit.v2_w()
    x = mid - (tagw + 4 + sum(ws2) + gap * (len(ws2) - 1)) / 2
    k.v2("feature-v2-tag", x, yBr0 + 39.6 + 1.0, group=g)
    x += tagw + 4
    for i, (t, w) in enumerate(zip(v2, ws2)):
        k.chip(f"feature-v2-{i}", x, yBr0 + 39.6, t, C["eg7"], C["eg1"], None, group=g)
        x += w + gap
    d.arrow("a-people", [(62 + 1.5, (yBr0 + yBr1) / 2), (FX0 - 1.2, (yBr0 + yBr1) / 2)], C["ink4"],
            sw=0.75, group=g, title="People use the web client in a browser")

    # ------------------------------------------------------------------ VM, caddy and request entry
    g = "vm"
    d.band("vm", VX0, yV0, VX1 - VX0, yV1 - yV0, fill=None, stroke=C["sl6"], sw=0.7, rx=12,
           dash=(3.0, 2.0), group=g,
           title="Docker Compose stack: on the owner's computer today; one Linux VM in the reference deployment")
    vm_cap = k.section("sec-vm", WX0, yV0 + 5.0, "Docker Compose stack", C["navy2"], group=g)
    d.label("vm-sub", vm_cap.x + vm_cap.w + 6, yV0 + 5.4,
            [desc("on your computer, localhost:3000", size=6.2, color=C["ink4"])], group=g)
    # Right of the request arrows, so no text crosses them.
    d.label("vm-ref", WX1, yV0 + 5.4,
            [desc("reference host: Linux VM, 2 vCPU · 4 GiB · 40 GiB", size=6.2, color=C["ink4"])],
            halign="right", group=g)
    d.card("caddy", WX0, yCad0, WX1 - WX0, yCad1 - yCad0,
           [name("caddy  ›  TLS and HSTS · the only trusted proxy, sets X-Forwarded-For · "
                 "maintenance page during restores", size=6.7, color=C["navy2"])],
           icon=ibadge("globe-lock", C["navy2"], C["navy1"], size=10, glyph=6.6, round_=True),
           layout="left", halign="left", fill=C["white"], stroke=C["rule"], sw=0.6, rx=7, pad=1.5, padx=4.5,
           gap=5, group=g, title="Caddy reverse proxy container (reference deployment; locally the browser "
                                 "reaches the web container on localhost:3000)")
    k.hosted("caddy-hosted", WX1 - 6 - k.hosted_w(), (yCad0 + yCad1) / 2 - 3.8, group=g)
    xh = (IX0 + IX1) / 2
    d.arrow("a-https", [(xh, yBr1 + 0.6), (xh, yW0 - 1.2)], HTTPS[0], sw=0.9, group=g,
            title="HTTPS requests through Caddy to the web container")
    k.flow_label("l-https", 1, HTTPS[0], xh - 5, yBr1 + 2.6,
                 [flowtxt("HTTPS (HTTP on localhost) · session cookie · CSRF header on writes")], align="right",
                 group=g)
    xs = ccx[3]
    d.arrow("a-sse", [(xs, yW0 - 0.6), (xs, yBr1 + 1.2)], LIVE[0], sw=0.9, dash=LIVE[1], group=g,
            title="V2: server-sent events tell the browser that its inbox changed")
    k.flow_label("l-sse", 8, LIVE[0], xs + 5, yBr1 + 2.6,
                 [flowtxt("V2 live updates · server-sent events", color=C["emer7"])], group=g)

    # ------------------------------------------------------------------ web container
    g = "web"
    d.band("web", WX0, yW0, WX1 - WX0, yW1 - yW0, fill=C["white"], stroke=C["eg7"], sw=1.0, rx=12, group=g,
           shadow=True,
           title="web container: Next.js 16 Pages Router, SSR pages and API routes")
    k.section("sec-web", IX0, yW0 + 5.5, "web · Next.js 16 Pages Router", C["eg7"], group=g)
    d.label("web-sub", IX1 + 2, yW0 + 5.9,
            [desc("SSR pages + API routes · proxy.ts nonce CSP and headers · Node 24 · readiness checks migrations",
                  size=6.2, color=C["ink4"])], halign="right", group=g)
    SPLIT = (IX0 + IX1) / 2
    d.card("api-routes", IX0, yA0, SPLIT - IX0 - 4, yA1 - yA0,
           [name("API routes  ›  typed wrapper", size=6.8, color=C["eg7"]),
            desc("Zod 4 validation, request IDs, one map for 25 error codes", size=6.2, color=C["eg7"])],
           icon=ibadge("route", C["eg7"], C["eg1"], size=12, glyph=7.6, round_=True),
           layout="left", halign="left", fill=C["eg0"], stroke=C["eg2"], sw=0.6, rx=7, pad=2, padx=4.5,
           gap=5, group=g, title="Every route validates input and maps errors through one wrapper")
    d.card("auth-gate", SPLIT + 4, yA0, IX1 - SPLIT - 4, yA1 - yA0,
           [name("Auth gate  ›  policy", size=6.8, color=C["vio7"]),
            desc("session or challenge cookie, CSRF, rate limits, visibility", size=6.2, color=C["vio7"])],
           icon=ibadge("shield-check", C["vio7"], C["vio1"], size=12, glyph=7.6, round_=True),
           layout="left", halign="left", fill=C["vio0"], stroke=C["vio2"], sw=0.6, rx=7, pad=2, padx=4.5,
           gap=5, group=g,
           title="Identity only from the verified session or challenge; capabilities and visibility checked "
                 "on every read and write")
    k.section("sec-social", IX0, yL1, "Social core", C["eg7"], group=g)
    k.section("sec-accounts", IX0, yL2, "Accounts, staff & platform", C["teal7"], group=g)

    def module(id, col, ya, yb, title, lines, icon, tint, stroke, v2=False, tip=""):
        ic, i_fill = tint
        x = cols[col]
        d.band(id, x, ya, TW, yb - ya, fill=C["sl0"], stroke=C["rule"], sw=0.6, rx=7, group=g, title=tip)
        head_w = TW - 10 - ((k.v2_w() + 3) if v2 else 0)
        d.card(f"{id}-head", x + 5, ya + 5, head_w, 12, [name(title, size=7.1)],
               icon=ibadge(icon, ic, i_fill, size=12, glyph=7.6, round_=True), layout="left", halign="left",
               fill=None, stroke=None, pad=0, gap=4, group=g)
        d.label(f"{id}-desc", x + 5, ya + 21, [desc(t, size=6.2) for t in lines], w=TW - 10, group=g)
        if v2:
            k.v2(f"{id}-v2", x + TW - 5 - k.v2_w(), ya + 7.2, group=g)

    EG = (C["eg7"], C["eg1"])
    TL = (C["teal7"], C["teal1"])
    module("m-members", 0, yT10, yT11, "Members", ["profiles, people lists,", "suggestions, followers"],
           "user-round", EG, C["eg2"], tip="MemberService")
    module("m-posts", 1, yT10, yT11, "Posts & replies", ["signed-cursor feed, posts,", "comments; V2 edits"],
           "messages-square", EG, C["eg2"], tip="PostService and CommentService")
    module("m-social", 2, yT10, yT11, "Social & safety", ["likes, follows, blocks,", "mutes; V2 bookmarks"],
           "heart", EG, C["eg2"], tip="SocialService: relationships and member safety")
    module("m-notify", 3, yT10, yT11, "Notifications", ["durable inbox, preferences;", "SSE from one LISTEN"],
           "bell", EG, C["eg2"], v2=True, tip="NotificationService (V2)")
    module("m-media", 4, yT10, yT11, "Media", ["Sharp re-encode to WebP;", "authorized, cached reads"],
           "image", EG, C["eg2"], tip="MediaService: upload pipeline and authorized delivery")
    module("m-auth", 0, yT20, yT21, "Auth & sessions", ["Argon2id, TOTP MFA,", "sessions, factor recovery"],
           "key-round", TL, C["teal2"], tip="AuthService")
    module("m-accounts", 1, yT20, yT21, "Accounts", ["deactivate, delete, purge;", "ZIP export of own data"],
           "user-round-cog", TL, C["teal2"], tip="AccountService")
    module("m-moderation", 2, yT20, yT21, "Moderation", ["reports, hide, suspend;", "roles, audit, member notices"],
           "flag", TL, C["teal2"], tip="ModerationService: reports; hide and restore content; suspend and "
                                       "reinstate accounts; roles; audit log; the member is emailed each "
                                       "action and its reason (D-36)")
    module("m-stats", 3, yT20, yT21, "Statistics", ["eight metrics from a 60 s", "snapshot; V2 trends"],
           "chart-column", TL, C["teal2"], tip="StatsService")
    module("m-quotas", 4, yT20, yT21, "Quotas & flags", ["rate limits, storage and", "email quotas, pause flags"],
           "gauge", TL, C["teal2"], tip="QuotaService and feature controls")

    TXX1 = 352.0
    d.card("transaction", IX0, yB0, TXX1 - IX0, yB1 - yB0,
           [name("Transaction helper  ›  one commit per change", size=6.8, color=C["eg7"]),
            desc("READ COMMITTED · locks: members › member pair › resources · 3 attempts", size=6.2,
                 color=C["eg7"]),
            desc("the change, its privacy journal entry and any job rows commit together", size=6.2,
                 color=C["eg7"])],
           icon=ibadge("lock-keyhole", C["eg7"], C["eg1"], size=12, glyph=7.6, round_=True),
           layout="left", halign="left", fill=C["eg0"], stroke=C["eg2"], sw=0.6, rx=7, pad=2, padx=4.5,
           gap=5, group=g, title="Only services open transactions; external calls become job rows")
    d.card("repositories", TXX1 + 8, yB0, IX1 - TXX1 - 8, yB1 - yB0,
           [name("Repositories  ›  Prisma 7", size=6.8, color=C["blue7"]),
            desc("pg driver adapter, explicit selections,", size=6.2, color=C["blue7"]),
            desc("raw SQL for locks, counters and statistics", size=6.2, color=C["blue7"])],
           icon=ibadge("database", C["blue7"], C["blue1"], size=12, glyph=7.6, round_=True),
           layout="left", halign="left", fill=C["blue0"], stroke=C["blue2"], sw=0.6, rx=7, pad=2, padx=4.5,
           gap=5, group=g, title="Focused data access on the caller's transaction client")

    # ------------------------------------------------------------------ postgres
    g = "data"
    d.band("postgres", WX0, yR0, PX1 - WX0, yR1 - yR0, fill=C["panel"], stroke=None, rx=12,
           group=g, title="postgres container: PostgreSQL 17, the single source of truth", shadow=True)
    d.card("postgres-head", WX0 + 6, yR0 + 6, PX1 - WX0 - 12, 17,
           [name("PostgreSQL 17", color=C["panel_text"]),
            desc("single source of truth · 29 tables, 33 with V2", size=6.2, color=C["panel_muted"])],
           icon=ibadge("database", C["panel_accent"], C["panel_tile"], size=15, glyph=9.4, round_=True),
           layout="left", halign="left", fill=None, stroke=None, pad=0, gap=5, group=g)
    recs = [["members, sessions", "MFA, tokens, challenges", "posts, comments", "likes, follows",
             "blocks, mutes"],
            ["media assets, variants", "privacy journal, segments", "jobs, quotas, rate limits",
             "reports, audit log", "statistics snapshot"]]
    colw = (PX1 - WX0 - 12) / 2
    for c, items in enumerate(recs):
        for r, t in enumerate(items):
            xx = WX0 + 7 + c * colw
            yy = yR0 + 28.5 + r * 8.9
            d.band(f"rec-key-{c}-{r}", xx, yy + 2.3, 3.0, 3.0, fill=C["panel_accent"], rx=1.5, group=g)
            d.label(f"rec-{c}-{r}", xx + 5.4, yy, [desc(t, size=6.2, color=C["panel_text"])], w=colw - 8, group=g)
    xq = WX0 + 52
    d.arrow("a-sql", [(xq, yW1 + 1.2), (xq, yR0 - 1.2)], SQL[0], sw=0.9, head_start=True, group=g,
            title="Repositories read and write PostgreSQL")
    k.flow_label("l-sql", 2, SQL[0], xq + 5, yW1 + 4.6, [flowtxt("SQL · one transaction per change")],
                 group=g)
    xn = PX1 - 26
    d.arrow("a-notify", [(xn, yR0 - 0.6), (xn, yW1 + 1.2)], LIVE[0], sw=0.9, dash=LIVE[1], group=g,
            title="V2: a committed notification raises NOTIFY; each web instance holds one LISTEN connection")
    d.label("l-notify", xn + 4.5, yW1 + 4.6, [flowtxt("V2  NOTIFY › LISTEN", color=C["emer7"])], group=g)

    # ------------------------------------------------------------------ one-shot migrate container (I-13)
    mig = [Line("migrate  ›  one-shot: applies migrations, then web and worker start",
                Style(6.2, 500, C["blue7"], lh=7.4))]
    mig_w = mig[0].width() + 12 + 3.5 + 9
    d.card("migrate", WX1 - mig_w, yW1 + 3.4, mig_w, 11.6, mig,
           icon=ibadge("database", C["blue7"], C["blue1"], size=9, glyph=6.0, round_=True), layout="left",
           halign="left", fill=C["white"], stroke=C["rule"], sw=0.5, rx=5.8, pad=0, padx=3.5, gap=3.5, group="data",
           title="migrate: the migration image runs prisma migrate deploy, then web and worker start (I-13)")

    # ------------------------------------------------------------------ worker
    g = "worker"
    d.band("worker", KX0, yR0, WX1 - KX0, yR1 - yR0, fill=C["white"], stroke=C["rule"], sw=0.6, rx=12,
           group=g, title="worker container: same image as web, runs npm run worker", shadow=True)
    d.card("worker-head", KX0 + 6, yR0 + 6, WX1 - KX0 - 12, 17,
           [name("Worker"), desc("same image as web · claims due jobs every 2 s, SKIP LOCKED", size=6.2)],
           icon=ibadge("cog", C["amb7"], C["amb1"], size=15, glyph=9.4, round_=True), layout="left", halign="left",
           fill=None, stroke=None, pad=0, gap=5, group=g)
    lists = [("Queued jobs", ["send email", "build export ZIP", "purge account", "clean up media"]),
             ("Periodic tasks", ["journal shipping · 15 s", "statistics refresh · 60 s",
                                 "due lifecycle work · 60 s", "retention sweep · hourly"])]
    lw = (WX1 - KX0 - 12) / 2
    for c, (head, items) in enumerate(lists):
        xx = KX0 + 7 + c * lw
        d.label(f"wk-h{c}", xx, yR0 + 27.5, [caps(head, C["amb7"], size=5.7)], group=g)
        for r, t in enumerate(items):
            yy = yR0 + 36.5 + r * 8.6
            d.dot(f"wk-b{c}-{r}", xx + 1.4, yy + 3.85, 1.0, C["amb6"], group=g)
            d.label(f"wk-{c}-{r}", xx + 5.4, yy, [desc(t, size=6.2, color=C["ink2"])], w=lw - 8, group=g)
    yj = yR0 + 31
    d.arrow("a-jobs", [(PX1 + 0.6, yj), (KX0 - 0.6, yj)], JOB[0], sw=0.9, dash=JOB[1], head_start=True, group=g,
            title="The worker claims job rows and records results in PostgreSQL")
    d.badge("l-jobs-n", (PX1 + KX0) / 2, yj - 7.2, 4, JOB[0], r=4.2, group=g)

    # ------------------------------------------------------------------ managed services
    g = "services"
    yMS = ym1 - 28 - 11.5
    svc_cap = k.section("sec-services", CX0, yMS, "External services", C["sl7"], group=g)
    d.label("services-sub", CX1, yMS + 0.4,
            [desc("locally: SeaweedFS (S3) · Mailpit (SMTP)", size=6.0, color=C["ink4"])], halign="right",
            group=g)

    def service(id, y_top, h, title, sub, lines, icon, tint, fill=C["white"], stroke=C["rule"], tip=""):
        ic, i_fill = tint
        d.band(id, CX0, y_top, CX1 - CX0, h, fill=fill, stroke=stroke, sw=0.6, rx=12, group=g, title=tip,
               shadow=True)
        d.card(f"{id}-head", CX0 + 6, y_top + 6, CX1 - CX0 - 12, 17, [name(title), desc(sub, size=6.2)],
               icon=ibadge(icon, ic, i_fill, size=15, glyph=9.4, round_=True), layout="left", halign="left", fill=None,
               stroke=None, pad=0, gap=5, group=g)
        if lines:
            d.label(f"{id}-desc", CX0 + 26, y_top + 27, [desc(t, size=6.2) for t in lines],
                    w=CX1 - CX0 - 32, group=g)

    MY0 = ym1 - 28
    service("media-bucket", MY0, 56, "Media and exports", "S3-compatible bucket · private, versioned",
            ["WebP variants in, authorized reads out", "(private, max-age=300, ETag); the worker",
             "writes export ZIPs and deletes released objects"],
            "hard-drive", (C["cy7"], C["cy1"]), tip="Private object storage for media variants and exports")
    d.arrow("a-media", [(cols[4] + TW + 0.6, ym1), (CX0 - 1.2, ym1)], S3[0], sw=0.9, head_start=True, group=g,
            title="Media: validated variants are written; reads are authorized per request")
    d.badge("l-media-n", (WX1 + CX0) / 2 + 4, ym1 - 7.4, 3, S3[0], r=4.2, group=g)

    OY0 = MY0 + 56 + 10
    service("observability", OY0, 46, "Logs, metrics, alerts", "JSON on stdout · monitoring when hosted",
            ["logs with request IDs, secrets redacted;", "hosted alerts: journal lag, overdue purge, budget"],
            "activity", (C["ink2"], C["sl1"]), tip="Structured logs from every container; metrics and alerts "
                                                    "belong to the reference deployment")
    yo = OY0 + 23
    d.arrow("a-logs", [(VX1 + 0.6, yo), (CX0 - 1.2, yo)], LOGS[0], sw=0.85, dash=LOGS[1], group=g,
            title="Logs and metrics from every container")

    SY0 = yR0
    service("smtp", SY0, 40, "Transactional SMTP", "Mailpit locally · verified domain when hosted",
            ["verification, reset, recovery, moderation, restore"],
            "mail", (C["amb7"], C["amb1"]), tip="Email: verification, password reset, factor recovery, "
                                                  "moderation notices (D-36), restore notices")
    ye = SY0 + 14.5
    d.arrow("a-email", [(WX1 + 0.6, ye), (CX0 - 1.2, ye)], JOB[0], sw=0.9, dash=JOB[1], group=g,
            title="The worker sends verification, reset, recovery, moderation and restore emails")
    d.badge("l-email-n", (WX1 + CX0) / 2 + 4, ye - 7.4, 5, JOB[0], r=4.2, group=g)
    JY0 = SY0 + 40 + 5
    service("journal-bucket", JY0, 40, "Privacy journal", "S3 bucket · object lock when hosted (I-14)",
            ["hash-chained NDJSON segments; key: put, get, list"], "file-lock", (C["plum7"], C["plum1"]),
            fill=C["plum0"], stroke=C["plum2"],
            tip="Write-once when hosted: compliance-mode object lock, 40 days (JOURNAL_OBJECT_LOCK, I-14); "
                "the local SeaweedFS bucket has none. The worker's key may only put, get and list")
    yjs = JY0 + 14.5
    d.arrow("a-journal", [(WX1 + 0.6, yjs), (CX0 - 1.2, yjs)], RECOVERY[0], sw=0.9, dash=RECOVERY[1], group=g,
            title="Every 15 s the worker ships hash-chained NDJSON journal segments")
    d.badge("l-journal-n", (WX1 + CX0) / 2 + 4, yjs - 7.4, 6, RECOVERY[0], r=4.2, group=g)

    # ------------------------------------------------------------------ legend
    g = "legend"
    LY0 = yBr0
    rows = [("HTTPS request", HTTPS, False),
            ("SQL read / write", SQL, True),
            ("Object storage (S3 API)", S3, True),
            ("Worker job or email", JOB, False),
            ("Recovery data: WAL, journal", RECOVERY, False),
            ("V2 live update signal", LIVE, False),
            ("Logs and metrics", LOGS, False)]
    MK0, MK1 = CX0 + 7, CX0 + 7 + k.hosted_w()      # marker column
    MKC, TX = (MK0 + MK1) / 2, MK1 + 5
    for i, (t, (col, dsh), both) in enumerate(rows):
        yy = LY0 + 5.5 + i * 7.9
        d.arrow(f"lg-{i}", [(MK0, yy + 3.9), (MK1, yy + 3.9)], col, sw=0.85, dash=dsh,
                head_start=both, group=g)
        d.label(f"lg-t{i}", TX, yy, [desc(t, size=6.2, color=C["ink2"])], group=g)
    yy = LY0 + 5.5 + 7 * 7.9
    d.badge("lg-badge", MKC, yy + 3.9, 1, C["ink3"], r=3.7, group=g)
    d.label("lg-t7", TX, yy, [desc("Numbered key flows", size=6.2, color=C["ink2"])], group=g)
    yy += 7.9
    k.v2("lg-v2", MKC - k.v2_w() / 2, yy + 0.2, group=g)
    d.label("lg-t8", TX, yy, [desc("Added in release 2.0", size=6.2, color=C["ink2"])], group=g)
    yy += 7.9
    k.hosted("lg-hosted", MK0, yy + 0.2, group=g)
    d.label("lg-t9", TX, yy, [desc("Reference deployment only, not provisioned", size=6.2, color=C["ink2"])],
            group=g)
    LY1 = yy + 7.9 + 5.0
    d.band("legend", CX0, LY0, CX1 - CX0, LY1 - LY0, fill=C["white"], stroke=C["rule"], sw=0.6, rx=12, group=g,
           shadow=True)

    # ------------------------------------------------------------------ recovery row
    g = "recovery"
    BKX1 = 150.0
    d.band("backups", VX0, yZ0, BKX1 - VX0, yZ1 - yZ0, fill=C["plum0"], stroke=C["plum2"], sw=0.6, rx=12,
           group=g, title="WAL-G base backups and WAL in an S3-compatible bucket", shadow=True)
    d.card("backups-head", VX0 + 6, yZ0 + 6, BKX1 - VX0 - 12, 17,
           [name("WAL-G backups"), desc("S3-compatible bucket", size=6.2)],
           icon=ibadge("database-backup", C["plum7"], C["plum1"], size=15, glyph=9.4, round_=True), layout="left",
           halign="left", fill=None, stroke=None, pad=0, gap=5, group=g)
    k.hosted("backups-hosted", BKX1 - 6 - k.hosted_w(), yZ0 + 7.0, group=g)
    d.label("backups-desc", VX0 + 7, yZ0 + 30,
            [desc("WAL archived every 60 s,", size=6.2), desc("daily base backup, 35 days", size=6.2)],
            w=BKX1 - VX0 - 14, group=g)
    xw = WX0 + 40
    d.arrow("a-wal", [(xw, yR1 + 0.6), (xw, yZ0 - 1.2)], RECOVERY[0], sw=0.9, dash=RECOVERY[1], group=g,
            title="PostgreSQL archives WAL with WAL-G")
    k.flow_label("l-wal", 7, RECOVERY[0], xw + 5, yR1 + 2.4, [flowtxt("WAL archiving")], group=g, halo=True)

    RX0 = BKX1 + 12
    d.band("restore", RX0, yZ0, CX1 - RX0, yZ1 - yZ0, fill=C["plum0"], stroke=C["plum2"], sw=0.6, rx=12, shadow=True,
           group=g, title="Restore runbook: a backup never brings back data a member deleted or a protection "
                          "a member or moderator set")
    rt = d.label("restore-title", RX0 + 7, yZ0 + 5.5,
                 [caps("Privacy-aware restore: a backup never undoes a privacy action", C["plum7"], size=5.9)],
                 group=g)
    k.hosted("restore-hosted", rt.x + rt.w + 5, yZ0 + 4.9, group=g)
    d.label("restore-sub", CX1 - 7, yZ0 + 5.7,
            [desc("each journal entry commits with its change; the newest entry per scope is replayed", size=6.0,
                  color=C["plum7"])], halign="right", group=g)
    d.arrow("a-backups", [(BKX1 + 0.6, (yZ0 + yZ1) / 2), (RX0 - 1.2, (yZ0 + yZ1) / 2)], RECOVERY[0], sw=0.9,
            dash=RECOVERY[1], group=g, title="The restore starts from the WAL-G backups")
    steps = [("Maintenance page", ["stop web and worker;", "Caddy serves the notice"]),
             ("WAL-G restore", ["database back to the", "chosen point in time"]),
             ("Verify journal", ["segment hashes and the", "chain in the bucket"]),
             ("Replay journal", ["newest entry per scope;", "every session revoked"]),
             ("Reconcile media", ["missing objects detached,", "unknown ones deleted"]),
             ("Sign off, reopen", ["smoke tests, owner signs;", "members sign in again"])]
    SG = 10.0
    sx0, sx1 = RX0 + 7, CX1 - 7
    sw_ = (sx1 - sx0 - SG * (len(steps) - 1)) / len(steps)
    sy0, sy1 = yZ0 + 17, yZ1 - 6
    for i, (t, lines) in enumerate(steps):
        x = sx0 + i * (sw_ + SG)
        d.band(f"step-{i}", x, sy0, sw_, sy1 - sy0, fill=C["white"], stroke=C["rule"], sw=0.5, rx=8, group=g)
        d.card(f"step-{i}-n", x + 4.6, sy0 + 4.4, 8.0, 8.0,
               [Line(str(i + 1), Style(5.6, 700, C["on_accent"], lh=6.6))], fill=C["plum6"], rx=4.0, pad=0,
               group=g, title=f"Restore step {i + 1}")
        d.label(f"step-{i}-t", x + 15.5, sy0 + 4.3, [name(t, size=6.8, color=C["plum7"])], w=sw_ - 19, group=g)
        d.label(f"step-{i}-d", x + 6, sy0 + 15.4, [desc(s, size=6.0, color=C["ink3"]) for s in lines],
                w=sw_ - 10, group=g)
        if i:
            yy = (sy0 + sy1) / 2
            d.arrow(f"step-a{i}", [(x - SG + 0.8, yy), (x - 1.0, yy)], C["plum6"], sw=0.8, group=g,
                    title=f"Restore step {i} ({steps[i - 1][0]}) leads to step {i + 1} ({t})")

    # ------------------------------------------------------------------ footnote
    fy = yZ1 + 6.5
    d.label("footnote", 10, fy,
            [desc("V2 marks additions in release 2.0; HOSTED marks the reference deployment, which is not "
                  "provisioned (owner decision, 22 December 2026). Intervals, limits and sizes are as implemented; "
                  "decisions D-01 to D-32 and findings I-01 to I-15 are in design/DECISIONS.md.", size=6.0,
                  color=C["ink4"])],
            group="footnote")
    d.H = fy + 7.4 + 8.0
    return d
