## Reading Room design tokens — source of truth for the Godot table.
## Colors and type match nerdicard-table-v3.html. Load fonts once.
class_name ReadingRoom
extends Object

const FELT := Color(0.082, 0.075, 0.059)
const FELT_1 := Color(0.110, 0.098, 0.078)
const FELT_2 := Color(0.141, 0.125, 0.098)
const PAPER := Color(0.961, 0.929, 0.867)
const PAPER_2 := Color(0.925, 0.886, 0.804)
const PAPER_3 := Color(0.871, 0.827, 0.729)
const INK := Color(0.133, 0.114, 0.086)
const INK_2 := Color(0.361, 0.325, 0.275)
const INK_3 := Color(0.545, 0.502, 0.443)
const INK_4 := Color(0.659, 0.616, 0.541)
const RED := Color(0.651, 0.208, 0.165)
const RED_2 := Color(0.761, 0.282, 0.227)
const BRASS := Color(0.827, 0.627, 0.290)
const BRASS_2 := Color(0.663, 0.478, 0.173)
const SLATE := Color(0.263, 0.388, 0.427)
const PLUM := Color(0.329, 0.251, 0.435)
const OCHRE := Color(0.541, 0.392, 0.157)
const MOSS := Color(0.290, 0.420, 0.271)
const CHALK := Color(0.937, 0.902, 0.831)
const CHALK_2 := Color(0.702, 0.659, 0.580)
const CHALK_3 := Color(0.490, 0.455, 0.400)
const PANEL := Color(0.106, 0.094, 0.075)
const PANEL_2 := Color(0.133, 0.118, 0.094)
const PANEL_3 := Color(0.165, 0.145, 0.114)
const PIT := Color(0.149, 0.129, 0.098)
const PIT_BRASS := Color(0.169, 0.141, 0.086)
const PIT_RED := Color(0.169, 0.102, 0.086)
const RECESS := Color(0.914, 0.871, 0.784)
const LINE_DARK := Color(0.059, 0.051, 0.039)
const LINE_LIT := Color(0.247, 0.220, 0.173)
const TICK := Color(0.365, 0.333, 0.267)
const DOT := Color(0.216, 0.192, 0.165)
const RULE := Color(0.937, 0.902, 0.831, 0.10)

const EDGE_FCC := SLATE
const EDGE_NUMBER := OCHRE
const EDGE_ACTION := RED
const EDGE_ANCHOR := PLUM

static var _serif: Font
static var _serif_italic: Font
static var _serif_bold: Font
static var _mono: Font
static var _mono_medium: Font
static var _sans: Font
static var _sans_medium: Font


static func serif() -> Font:
	if _serif == null:
		_serif = _load("res://fonts/Newsreader-Regular.ttf")
	return _serif


static func serif_italic() -> Font:
	if _serif_italic == null:
		_serif_italic = _load("res://fonts/Newsreader-Italic.ttf")
	return _serif_italic


static func serif_bold() -> Font:
	if _serif_bold == null:
		_serif_bold = _load("res://fonts/Newsreader-SemiBold.ttf")
	return _serif_bold


static func mono() -> Font:
	if _mono == null:
		_mono = _load("res://fonts/IBMPlexMono-Regular.ttf")
	return _mono


static func mono_medium() -> Font:
	if _mono_medium == null:
		_mono_medium = _load("res://fonts/IBMPlexMono-Medium.ttf")
	return _mono_medium


static func sans() -> Font:
	if _sans == null:
		_sans = _load("res://fonts/Inter-Regular.ttf")
	return _sans


static func sans_medium() -> Font:
	if _sans_medium == null:
		_sans_medium = _load("res://fonts/Inter-Medium.ttf")
	return _sans_medium


static func _load(path: String) -> Font:
	var font := load(path) as FontFile
	if font != null:
		return font
	var fallback := SystemFont.new()
	fallback.font_names = PackedStringArray(["Georgia", "Iowan Old Style", "Times New Roman"])
	return fallback


const PAPER_SHADER := preload("res://shaders/paper.gdshader")


## Drop-shadow plate matching nerdicard-table-v3.html. Visible cream is the
## SDF PaperStock; this StyleBox is transparent so CSS 3–4px corners stay sharp.
static func paper_fill(radius := 4.0, hair := 0.0, hover := false, dead := false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	if dead:
		sb.bg_color = Color(0.859, 0.820, 0.737, 1.0)
	else:
		# Tiny alpha so the drop-shadow still has a rounded rect to follow.
		sb.bg_color = Color(PAPER.r, PAPER.g, PAPER.b, 0.02)
	var rad := maxi(1, int(round(radius)))
	sb.set_corner_radius_all(rad)
	sb.corner_detail = 6
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.set_content_margin_all(0)
	sb.set_border_width_all(0)
	sb.shadow_color = Color(0, 0, 0, 0.90 if hover else 0.78)
	sb.shadow_size = 18 if hover else 12
	sb.shadow_offset = Vector2(0, 10 if hover else 7)
	if hair > 0.5:
		# Hairline lives in the shader. Keep this box fill-free.
		pass
	return sb


## Cream StyleBox for Buttons (decks). A ColorRect child would cover the glyph.
static func paper_button_fill(radius := 3.0, hover := false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = PAPER.lerp(PAPER_2, 0.22)
	sb.set_corner_radius_all(maxi(1, int(round(radius))))
	sb.corner_detail = 8
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.set_content_margin_all(0)
	sb.set_border_width_all(0)
	sb.border_width_top = 1
	sb.border_color = Color(1, 1, 1, 0.55)
	sb.shadow_color = Color(0, 0, 0, 0.90 if hover else 0.78)
	sb.shadow_size = 14 if hover else 10
	sb.shadow_offset = Vector2(0, 8 if hover else 6)
	return sb


static func paper_box(shadow := true) -> StyleBoxFlat:
	var sb := paper_fill(4.0, 0.0, false, false)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 10
	sb.content_margin_bottom = 10
	if not shadow:
		sb.shadow_size = 0
	return sb


static func shadow_only(radius := 4.0, hover := false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_corner_radius_all(int(radius))
	sb.corner_detail = 16
	sb.anti_aliasing = true
	sb.set_border_width_all(0)
	sb.shadow_color = Color(0, 0, 0, 0.72 if hover else 0.55)
	sb.shadow_size = 14 if hover else 10
	sb.shadow_offset = Vector2(0, 10 if hover else 6)
	return sb


static func dress_paper(
	host: Control,
	radius := 4.0,
	stripe_w := 0.0,
	ruled := 24.0,
	hair := 1.0
) -> ShaderMaterial:
	# SDF PaperStock draws the cream (CSS 3–4px). StyleBox is shadow-only.
	# Buttons keep a cream StyleBox — a ColorRect child would cover the glyph.
	host.clip_contents = false
	host.set_meta("paper_radius", radius)
	host.set_meta("paper_hair", hair)
	host.set_meta("paper_ruled", ruled)
	host.set_meta("paper_stripe", stripe_w)
	var inset := 0.0 if ruled <= 10.0 else 9.0
	host.set_meta("paper_inset", inset)
	if host is BaseButton:
		var fill := paper_button_fill(radius, false)
		_apply_host_fill(host, fill, radius, hair)
		_ensure_stripe(host, stripe_w, inset)
		if ruled >= 8.0 and not host.draw.is_connected(_draw_rules):
			host.draw.connect(_draw_rules.bind(host))
		host.set_meta("paper_mat", null)
		host.queue_redraw()
		return null
	var fill := paper_fill(radius, hair, false, false)
	_apply_host_fill(host, fill, radius, hair)
	var mat := _bind_stock(host, radius, stripe_w, ruled, hair, inset)
	host.set_meta("paper_mat", mat)
	var stripe := host.get_node_or_null("PaperStripe") as ColorRect
	if stripe:
		stripe.visible = false
	if host.draw.is_connected(_draw_rules):
		host.draw.disconnect(_draw_rules)
	host.queue_redraw()
	return mat


static func _apply_host_fill(host: Control, fill: StyleBoxFlat, radius: float, hair: float) -> void:
	host.set_meta("paper_sb", fill)
	if host is BaseButton:
		var hover := paper_button_fill(radius, true)
		host.add_theme_stylebox_override("normal", fill)
		host.add_theme_stylebox_override("hover", hover)
		host.add_theme_stylebox_override("pressed", fill)
		host.add_theme_stylebox_override("focus", fill)
		host.add_theme_stylebox_override("disabled", fill)
	elif host is Panel or host is PanelContainer:
		host.add_theme_stylebox_override("panel", fill)


static func _ensure_stripe(host: Control, stripe_w: float, inset := 9.0) -> void:
	var stripe := host.get_node_or_null("PaperStripe") as ColorRect
	if stripe_w <= 0.15:
		if stripe != null:
			stripe.visible = false
		return
	if stripe == null:
		stripe = ColorRect.new()
		stripe.name = "PaperStripe"
		stripe.mouse_filter = Control.MOUSE_FILTER_IGNORE
		host.add_child(stripe)
		host.move_child(stripe, 0)
	stripe.visible = true
	stripe.color = SLATE
	stripe.set_anchors_preset(Control.PRESET_LEFT_WIDE)
	stripe.offset_left = 0
	stripe.offset_right = stripe_w
	stripe.offset_top = inset
	stripe.offset_bottom = -inset
	stripe.z_index = 0
	stripe.show_behind_parent = false


static func _button_paper_mat(
	host: Control,
	radius: float,
	stripe_w: float,
	ruled: float,
	hair: float
) -> ShaderMaterial:
	var mat: ShaderMaterial = null
	if host.has_meta("paper_mat"):
		mat = host.get_meta("paper_mat") as ShaderMaterial
	if mat == null or mat.shader != PAPER_SHADER:
		mat = ShaderMaterial.new()
		mat.shader = PAPER_SHADER
	_prime_mat(mat, radius, stripe_w, ruled, hair, 9.0)
	var sz := host.size
	if sz.x < 2.0:
		sz = host.custom_minimum_size
	if sz.x < 2.0:
		sz = Vector2(58, 90)
	mat.set_shader_parameter("size", sz)
	return mat


static func _bind_stock(
	host: Control,
	radius: float,
	stripe_w: float,
	ruled: float,
	hair: float,
	stripe_inset := 9.0
) -> ShaderMaterial:
	var stock := host.get_node_or_null("PaperStock") as ColorRect
	if stock == null:
		stock = ColorRect.new()
		stock.name = "PaperStock"
		stock.mouse_filter = Control.MOUSE_FILTER_IGNORE
		stock.color = Color.WHITE
		stock.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		stock.size_flags_vertical = Control.SIZE_EXPAND_FILL
		host.add_child(stock)
	host.move_child(stock, 0)
	# First child, in front of the shadow StyleBox, under later copy.
	# show_behind_parent hid the cream (0-size / felt showing through).
	stock.show_behind_parent = false
	stock.z_index = 0
	stock.z_as_relative = true
	var mat := stock.material as ShaderMaterial
	if mat == null or mat.shader != PAPER_SHADER:
		mat = ShaderMaterial.new()
		mat.shader = PAPER_SHADER
		stock.material = mat
	_prime_mat(mat, radius, stripe_w, ruled, hair, stripe_inset)
	stock.set_meta("paper_mat", mat)
	_sync_stock(host, stock)
	if not stock.has_meta("paper_hooked"):
		stock.set_meta("paper_hooked", true)
		stock.resized.connect(_on_paper_resized.bind(stock))
		host.resized.connect(_on_host_paper_resized.bind(host, stock))
	var sync := func() -> void:
		_sync_stock(host, stock)
	sync.call_deferred()
	return mat


static func _prime_mat(
	mat: ShaderMaterial,
	radius: float,
	stripe_w: float,
	ruled: float,
	hair: float,
	stripe_inset := 9.0
) -> void:
	mat.set_shader_parameter("paper", PAPER)
	mat.set_shader_parameter("paper2", PAPER_2)
	mat.set_shader_parameter("paper3", PAPER_3)
	mat.set_shader_parameter("ink", INK)
	mat.set_shader_parameter("glow", BRASS)
	mat.set_shader_parameter("radius", radius)
	mat.set_shader_parameter("stripe_w", stripe_w)
	mat.set_shader_parameter("stripe_inset", stripe_inset)
	mat.set_shader_parameter("ruled", ruled)
	mat.set_shader_parameter("rule_alpha", 0.035 if ruled > 12.0 else 0.07)
	mat.set_shader_parameter("hair", hair)
	mat.set_shader_parameter("tape", 0.0)
	mat.set_shader_parameter("pad", 12.0)


static func _sync_stock(host: Control, stock: ColorRect) -> void:
	if host == null or stock == null:
		return
	# Pad 12px so edgeGlow / thinkBreathe / tape can draw OUTSIDE the paper,
	# matching HTML box-shadow (the SDF used to discard past the rect).
	# Sheets set paper_pad to 0: the cream must fill the panel exactly.
	var pad := float(host.get_meta("paper_pad", 12.0))
	stock.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	stock.offset_left = -pad
	stock.offset_top = -pad
	stock.offset_right = pad
	stock.offset_bottom = pad
	var sz := stock.size
	if sz.x < 2.0 or sz.y < 2.0:
		sz = host.size
	if sz.x < 2.0 or sz.y < 2.0:
		sz = host.custom_minimum_size
	if sz.x < 2.0 or sz.y < 2.0:
		sz = Vector2(296, 156)
	if pad > 0.0 and host.size.x >= 2.0 and host.size.y >= 2.0:
		sz = host.size + Vector2(pad * 2.0, pad * 2.0)
	var mat := stock.material as ShaderMaterial
	if mat != null:
		mat.set_shader_parameter("pad", pad)
		mat.set_shader_parameter("size", sz)


static func tint_paper(host: Control, dead: float, glow: float) -> void:
	if host == null:
		return
	var mat: ShaderMaterial = null
	if host.has_meta("paper_mat"):
		mat = host.get_meta("paper_mat") as ShaderMaterial
	if mat == null:
		var stock := host.get_node_or_null("PaperStock") as ColorRect
		if stock != null:
			mat = stock.material as ShaderMaterial
	if mat != null:
		mat.set_shader_parameter("dead", clampf(dead, 0.0, 1.0))
		mat.set_shader_parameter("glow_amt", clampf(glow, 0.0, 1.0))
	var fill := host.get_meta("paper_sb") as StyleBoxFlat
	if fill == null:
		return
	var g := clampf(glow, 0.0, 1.0)
	if host is BaseButton:
		if dead > 0.5:
			fill.bg_color = Color(0.859, 0.820, 0.737)
		else:
			fill.bg_color = PAPER.lerp(PAPER_2, 0.22)
		if g > 0.02:
			# HTML deckBreathe: `box-shadow: 0 0 0 2px brass` — a ring OUTSIDE
			# the paper. expand_margin keeps the 2px from eating the cream.
			fill.set_border_width_all(2)
			fill.border_color = Color(BRASS.r, BRASS.g, BRASS.b, 0.22 + 0.78 * g)
			fill.expand_margin_left = 2
			fill.expand_margin_right = 2
			fill.expand_margin_top = 2
			fill.expand_margin_bottom = 2
			fill.shadow_color = Color(0, 0, 0, 0.90)
			fill.shadow_size = 10 + int(8.0 * g)
			fill.shadow_offset = Vector2(0, 8)
		else:
			fill.set_border_width_all(0)
			fill.border_width_top = 1
			fill.border_color = Color(1, 1, 1, 0.55)
			fill.expand_margin_left = 0
			fill.expand_margin_right = 0
			fill.expand_margin_top = 0
			fill.expand_margin_bottom = 0
			fill.shadow_color = Color(0, 0, 0, 0.78)
			fill.shadow_size = 10
			fill.shadow_offset = Vector2(0, 6)
	else:
		if g > 0.02:
			fill.shadow_color = Color(BRASS.r, BRASS.g, BRASS.b, 0.18 + 0.40 * g)
			fill.shadow_size = 16 + int(10.0 * g)
		else:
			fill.shadow_color = Color(0, 0, 0, 0.78)
			fill.shadow_size = 12
	host.queue_redraw()


static func _on_host_paper_resized(host: Control, stock: ColorRect) -> void:
	_sync_stock(host, stock)


static func _on_paper_resized(stock: ColorRect) -> void:
	if stock == null:
		return
	var mat := stock.material as ShaderMaterial
	if mat != null and stock.size.x >= 2.0:
		mat.set_shader_parameter("size", stock.size)


static func circle_shader() -> ShaderMaterial:
	var sh := Shader.new()
	sh.code = """shader_type canvas_item;
void fragment() {
	float d = length(UV - vec2(0.5));
	float a = 1.0 - smoothstep(0.46, 0.50, d);
	COLOR = vec4(COLOR.rgb, COLOR.a * a);
	if (a < 0.02) discard;
}
"""
	var mat := ShaderMaterial.new()
	mat.shader = sh
	return mat


static func panel_box() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = PANEL
	sb.set_corner_radius_all(0)
	sb.border_color = Color(0, 0, 0, 0.55)
	sb.set_border_width_all(0)
	return sb


static func brass_button() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = BRASS
	sb.set_corner_radius_all(4)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.border_width_top = 1
	sb.border_color = Color(1, 1, 1, 0.35)
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	sb.shadow_color = Color(0, 0, 0, 0.55)
	sb.shadow_size = 8
	sb.shadow_offset = Vector2(0, 4)
	return sb


static func ink_button() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_corner_radius_all(4)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.set_border_width_all(1)
	sb.border_color = LINE_LIT
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	return sb


static func pit_disabled() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = PIT
	sb.set_corner_radius_all(4)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	return sb


## Modal paper (waiting, defense, game-over, construction). Cream fill
## radius 4, no hairline, no stripe — HTML .sheet (no wax tape on sheets!).
static func dress_sheet(host: Control, radius := 4.0) -> ShaderMaterial:
	host.clip_contents = false
	var fill := paper_fill(radius, 0.0, false, false)
	# Opaque cream so the stylebox margin, if any, is paper and not the scrim.
	fill.bg_color = PAPER
	# HTML .sheet: 0 44px 96px -32px rgba(0,0,0,1), 0 3px 9px rgba(0,0,0,.5).
	# The negative spread keeps a hard black rim off the paper edge.
	fill.shadow_size = 56
	fill.shadow_offset = Vector2(0, 28)
	fill.shadow_color = Color(0, 0, 0, 0.42)
	_apply_host_fill(host, fill, radius, 0.0)
	host.set_meta("paper_radius", radius)
	host.set_meta("paper_hair", 0.0)
	host.set_meta("paper_ruled", 0.0)
	# Sheets have no outside glow. A 12px shader inset on a container-sized
	# PaperStock leaves a scrim ring and lets fields draw past the cream.
	host.set_meta("paper_pad", 0.0)
	var mat := _bind_stock(host, radius, 0.0, 0.0, 0.0, 0.0)
	if mat != null:
		mat.set_shader_parameter("tape", 0.0)
	host.set_meta("paper_mat", mat)
	return mat


## Docked staging tray paper — HTML #tray .paper has the wax tape on top.
static func dress_tray(host: Control, radius := 3.0) -> ShaderMaterial:
	var mat := dress_sheet(host, radius)
	# Tape hangs 9px above the paper, so trays keep the outside pad.
	host.set_meta("paper_pad", 12.0)
	if mat != null:
		mat.set_shader_parameter("tape", 1.0)
	var stock := host.get_node_or_null("PaperStock") as ColorRect
	_sync_stock(host, stock)
	add_wax_tape(host)
	return mat


## HTML #tray .paper::before — 86×18 tape overlapping the top edge (top: −9px).
## Drawn in the paper shader's 12px pad so it hangs over the sheet, not under copy.
static func add_wax_tape(host: Control) -> void:
	if host == null:
		return
	host.clip_contents = false
	var box := _sheet_vbox(host)
	var leftovers: Array = [host.get_node_or_null("WaxTape")]
	if box:
		leftovers.append(box.get_node_or_null("WaxTape"))
	for node in leftovers:
		if node:
			node.get_parent().remove_child(node)
			node.queue_free()
	if host.draw.is_connected(_draw_wax_tape):
		host.draw.disconnect(_draw_wax_tape)
	var mat: ShaderMaterial = null
	if host.has_meta("paper_mat"):
		mat = host.get_meta("paper_mat") as ShaderMaterial
	if mat == null:
		var stock := host.get_node_or_null("PaperStock") as ColorRect
		if stock != null:
			mat = stock.material as ShaderMaterial
	if mat != null:
		mat.set_shader_parameter("tape", 1.0)
	host.queue_redraw()


static func _draw_wax_tape(host: Control) -> void:
	if host == null:
		return
	var c := Vector2(host.size.x * 0.5, 0.0)
	host.draw_set_transform(c, deg_to_rad(-1.2), Vector2.ONE)
	var r := Rect2(-43.0, -9.0, 86.0, 18.0)
	host.draw_rect(r, Color(0.851, 0.780, 0.620), true)
	host.draw_rect(r, Color(0.784, 0.714, 0.553), false, 1.0)
	host.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)


static func _draw_rules(host: Control) -> void:
	if host == null:
		return
	var ruled := float(host.get_meta("paper_ruled", 0.0))
	if ruled < 8.0:
		return
	var alpha := 0.035 if ruled > 12.0 else 0.07
	var col := Color(INK.r, INK.g, INK.b, alpha)
	var y := ruled
	while y < host.size.y - 1.0:
		host.draw_line(Vector2(1.0, y), Vector2(host.size.x - 1.0, y), col, 1.0)
		y += ruled


static func _sheet_vbox(host: Control) -> BoxContainer:
	if host == null:
		return null
	for child in host.get_children():
		if child is BoxContainer:
			return child as BoxContainer
	return null


static func recess_fill() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = RECESS
	sb.set_corner_radius_all(3)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 1.4
	sb.set_border_width_all(1)
	sb.border_color = Color(INK.r, INK.g, INK.b, 0.16)
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 14
	sb.content_margin_bottom = 14
	return sb


static func token_fill(op := false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_corner_radius_all(3)
	sb.corner_detail = 6
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.set_border_width_all(1)
	sb.border_color = Color(INK.r, INK.g, INK.b, 0.24)
	sb.content_margin_left = 11
	sb.content_margin_right = 11
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	if op:
		sb.bg_color = Color(0, 0, 0, 0)
	return sb


static func scrim_material() -> ShaderMaterial:
	var sh := Shader.new()
	sh.code = """shader_type canvas_item;
void fragment() {
	vec2 p = (UV - vec2(0.5, 0.42)) / vec2(0.60, 0.45);
	float d = length(p);
	vec3 a = vec3(0.110, 0.094, 0.075);
	vec3 b = vec3(0.047, 0.039, 0.027);
	vec3 col = mix(a, b, smoothstep(0.0, 0.78, d));
	COLOR = vec4(col, 1.0);
}
"""
	var mat := ShaderMaterial.new()
	mat.shader = sh
	return mat


## Wrap a container child so CSS-style translateY lifts do not reflow the row.
## The wrap stays in the BoxContainer; tween `host.position.y` for the lift.
static func wrap_for_lift(host: Control) -> Control:
	if host == null:
		return null
	var parent := host.get_parent() as Control
	if parent != null and bool(parent.get_meta("lift_wrap", false)):
		return parent
	if parent == null:
		return host
	var idx := host.get_index()
	var keep := host.name
	var wrap := Control.new()
	wrap.name = "%sLift" % keep
	wrap.set_meta("lift_wrap", true)
	var sz := host.custom_minimum_size
	if sz.x < 2.0:
		sz = host.size
	if sz.x < 2.0:
		sz = Vector2(58, 90)
	wrap.custom_minimum_size = sz
	wrap.size_flags_horizontal = host.size_flags_horizontal
	wrap.size_flags_vertical = host.size_flags_vertical
	wrap.clip_contents = false
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(wrap)
	parent.move_child(wrap, idx)
	host.reparent(wrap)
	# TOP_LEFT + explicit size so lift_y can tween position. FULL_RECT fights that.
	host.anchor_left = 0.0
	host.anchor_top = 0.0
	host.anchor_right = 0.0
	host.anchor_bottom = 0.0
	host.offset_left = 0.0
	host.offset_top = 0.0
	host.offset_right = 0.0
	host.offset_bottom = 0.0
	host.position = Vector2.ZERO
	host.size = sz
	host.set_meta("lift_rest", Vector2.ZERO)
	host.name = "LiftHost"
	wrap.name = keep
	wrap.resized.connect(func() -> void:
		if host != null and is_instance_valid(host) and wrap.size.x >= 2.0:
			host.size = wrap.size
	)
	return wrap


## HTML translateY lift. `dy` is negative to rise (decks −6, boards −3).
static func lift_y(host: Control, dy: float, seconds := 0.22) -> void:
	if host == null:
		return
	var rest: Vector2 = host.get_meta("lift_rest", Vector2.ZERO)
	if host.has_meta("lift_tw"):
		var old: Tween = host.get_meta("lift_tw")
		if old != null and old.is_valid():
			old.kill()
	var tw := host.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(host, "position", rest + Vector2(0.0, dy), seconds)
	host.set_meta("lift_tw", tw)


static func pad_vbox(box: BoxContainer, h := 28, v := 22) -> void:
	if box == null or box.get_node_or_null("SheetPadTop") != null:
		return
	var parent := box.get_parent()
	if parent is PanelContainer:
		var old_sb := (parent as PanelContainer).get_theme_stylebox("panel")
		var sb := old_sb.duplicate() as StyleBoxFlat if old_sb is StyleBoxFlat else StyleBoxFlat.new()
		sb.content_margin_left = float(h)
		sb.content_margin_right = float(h)
		sb.content_margin_top = float(v)
		sb.content_margin_bottom = float(v)
		(parent as PanelContainer).add_theme_stylebox_override("panel", sb)
		parent.set_meta("paper_sb", sb)
	var top := Control.new()
	top.name = "SheetPadTop"
	top.custom_minimum_size = Vector2(0, 0)
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(top)
	box.move_child(top, 0)
	var bot := Control.new()
	bot.name = "SheetPadBot"
	bot.custom_minimum_size = Vector2(0, 0)
	bot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(bot)


static func sheet_in(node: Control) -> void:
	if node == null:
		return
	var tree := node.get_tree()
	if tree != null and tree.current_scene != null \
		and String(tree.current_scene.scene_file_path).contains("screenshot"):
		node.modulate.a = 1.0
		node.scale = Vector2.ONE
		node.rotation_degrees = 0.0
		return
	node.modulate.a = 0.0
	var pivot := node.size * 0.5
	if pivot == Vector2.ZERO:
		pivot = node.custom_minimum_size * 0.5
	node.pivot_offset = pivot + Vector2(0, 22.0)
	node.rotation_degrees = 0.7
	node.scale = Vector2(0.982, 0.982)
	var tw := node.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(node, "modulate:a", 1.0, 0.16)
	tw.parallel().tween_property(node, "scale", Vector2.ONE, 0.38)
	tw.parallel().tween_property(node, "rotation_degrees", 0.0, 0.38)
	tw.parallel().tween_property(node, "pivot_offset", pivot, 0.38)


## HTML paperLand — tray/sheet drops 8px and un-squishes.
static func paper_land(node: Control) -> void:
	if node == null:
		return
	var pivot := Vector2(node.size.x * 0.5, 0.0)
	if pivot.x < 1.0:
		pivot.x = node.custom_minimum_size.x * 0.5
	node.pivot_offset = pivot
	node.scale = Vector2(0.98, 0.98)
	node.modulate.a = 1.0
	var tw := node.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(node, "scale", Vector2.ONE, 0.4)


static func red_button() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = RED
	sb.set_corner_radius_all(4)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 11
	sb.content_margin_bottom = 11
	return sb


static func apply_label(label: Label, font: Font, size: int, color: Color) -> void:
	label.add_theme_font_override("font", font)
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", color)


static func hp_display(hp10: int) -> String:
	return "%.1f" % (float(hp10) / 10.0)
