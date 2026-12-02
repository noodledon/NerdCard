## Reading Room table shell. Docks player boards into the arena and
## drives phase/turn/danger attributes used by the felt and the rail.
extends Control

const PHASE_ORDER: Array[String] = ["construction", "draw", "play", "defense", "resolution"]
const DropPadScript = preload("res://scripts/DropPad.gd")
const WoodColumnScript = preload("res://scripts/WoodColumn.gd")
const ConstructionSheetScript = preload("res://scripts/ConstructionSheet.gd")
const CardButtonScript = preload("res://scripts/CardButton.gd")
const StageSheetsScript = preload("res://scripts/StageSheets.gd")
const PlayerPanelScene = preload("res://scenes/PlayerPanel.tscn")

@onready var opponent_panel: PlayerPanel = $Shell/Main/ColOpp/OpponentPanel
@onready var local_panel: PlayerPanel = $Shell/RailBar/LocalPanel
@onready var opp_boards_host: Control = $Shell/Main/Center/OppBoards
@onready var my_boards_host: Control = $Shell/Main/Center/MyBoards
@onready var danger: ColorRect = $Danger
@onready var clock: ClockRing = $Shell/TopBar/Clock
@onready var pips: HBoxContainer = $Shell/Main/Center/Seam/Prompt/PromptRow/Pips
@onready var fuse_bars: HBoxContainer = $Shell/Main/ColAct/Fuse/FuseCol/Bars
@onready var fuse_text: Label = $Shell/Main/ColAct/Fuse/FuseCol/FuseText
@onready var turn_flag: Label = $Shell/Main/Center/Seam/Prompt/PromptRow/TurnFlag
@onready var headline: RichTextLabel = $Shell/Main/Center/Seam/Prompt/PromptRow/HeadlineBox/TurnHint
@onready var hint: Label = $Shell/Main/Center/Seam/Prompt/PromptRow/HeadlineBox/Hint
@onready var discard_n: Label = $Shell/Main/Center/Seam/Discard/DiscardCol/DiscardN
@onready var econ: HBoxContainer = $Shell/RailBar/Cmds/Econ
@onready var pip_act_1: ColorRect = $Shell/RailBar/Cmds/Econ/Acts/P1
@onready var pip_act_2: ColorRect = $Shell/RailBar/Cmds/Econ/Acts/P2
@onready var pip_agg: ColorRect = $Shell/RailBar/Cmds/Econ/Atk/PA
@onready var opp_hand_n: Label = $Shell/Main/ColOpp/Facts/HandFact/Value
@onready var opp_live: Label = $Shell/Main/ColOpp/Facts/LiveFact/Value
@onready var opp_trap: Label = $Shell/Main/ColOpp/Facts/TrapFact/Value
@onready var opp_iso: Label = $Shell/Main/ColOpp/Facts/IsoFact/Value
@onready var opp_eval: Label = $Shell/Main/ColOpp/Facts/EvalFact/Value
@onready var opp_mini: HBoxContainer = $Shell/Main/ColOpp/Facts/Mini
@onready var mark: Label = $Shell/TopBar/Mark
@onready var seat_chip: Label = $Shell/TopBar/SeatChip
@onready var turn_chip: Label = $Shell/TopBar/TurnChip
@onready var pr_phase: Label = $Shell/TopBar/PhaseRead/PrPhase
@onready var pr_sub: Label = $Shell/TopBar/PhaseRead/PrSub

signal construction_submitted(board_id: String, expression: String)
signal defense_card_picked(card_id: String)
signal tray_confirmed
signal tray_cancelled
signal anchor_chosen(card_id: String)
signal anchors_closed
signal cinema_closed

var table_phase: String = "waiting"
var table_turn_you: bool = false
var _side_opp: Label
var _side_me: Label
var _docked := false
var _danger_t := 0.0
var _deck_breathe_t := 0.0
var _last_flag := ""
var _last_pip := -1
var _last_phase_text := ""
var _last_headline := ""
var _prompt_sweep: ColorRect
var fx: TableFx
var _feed_list: VBoxContainer
var _circle_mat: ShaderMaterial
var _deck_drawable := false
var _col_opp: Control
var _col_act: Control
var cons_sheet: Node
var stage: Node
var _def_title: Label
var _def_sub: Label
var _def_timer: ColorRect
var _def_fill: ColorRect
var _def_cards: HBoxContainer
var _def_note: Label
var _def_tag: Label
var _extra_plaques: Array = []
var _extra_board_rows: Array = []
var _extra_plaque_host: VBoxContainer
var _extra_plaque_scroll: ScrollContainer
var _extra_board_host: VBoxContainer
var _extra_board_scroll: ScrollContainer


func _ready() -> void:
	_dock_boards()
	_style_chrome()
	_install_fx()
	_round_dots()
	_hatch_discard()
	_ensure_construction_sheet()
	_ensure_stage_sheets()
	_dress_defense_sheet()
	_dress_deck_faces_early()
	_ensure_side_labels()
	set_process(true)


func _dock_boards() -> void:
	if _docked:
		return
	_docked = true
	_reparent_boards(opponent_panel, opp_boards_host, true)
	_reparent_boards(local_panel, my_boards_host, false)
	_ensure_roster_hosts()


func _reparent_boards(panel: PlayerPanel, host: Control, is_opp: bool = false) -> void:
	if panel == null or host == null:
		return
	if panel == opponent_panel:
		is_opp = true
	elif panel == local_panel:
		is_opp = false
	var boards: Control = panel.function_board_panel
	if boards == null:
		return
	if boards.get_parent() == host:
		return
	boards.reparent(host)
	boards.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	# HTML territories: their board sits high, yours sits down by the hand.
	boards.size_flags_vertical = (
		Control.SIZE_SHRINK_BEGIN if is_opp else Control.SIZE_SHRINK_END
	)
	boards.alignment = BoxContainer.ALIGNMENT_CENTER
	boards.mouse_filter = Control.MOUSE_FILTER_STOP
	for child in boards.get_children():
		if child is Control:
			var slot := child as Control
			slot.mouse_filter = Control.MOUSE_FILTER_STOP
			slot.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
			slot.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	if panel.card_panel:
		panel.card_panel.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		panel.card_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	# Boards leave the plaque, so the plaque's _can_drop_data no longer
	# covers them. DropPad forwards onto game.gd using the seat zone.
	if boards.get_script() == null:
		boards.set_script(DropPadScript)
		boards.set("zone_name", "opp" if is_opp else "self")


## Two-player keeps the scene OpponentPanel and OppBoards row. Extra seats
## get stacked plaques under that plaque and extra board rows in a scroll.
func sync_opponent_roster(count: int) -> Array:
	_ensure_roster_hosts()
	count = maxi(0, count)
	var extra_n := maxi(0, count - 1)
	while _extra_plaques.size() < extra_n:
		_spawn_extra_opponent()
	for i in _extra_plaques.size():
		var show := i < extra_n
		(_extra_plaques[i] as CanvasItem).visible = show
		if i < _extra_board_rows.size():
			(_extra_board_rows[i] as CanvasItem).visible = show
	if _extra_plaque_scroll != null:
		_extra_plaque_scroll.visible = extra_n > 0
	if _extra_board_scroll != null:
		_extra_board_scroll.visible = extra_n > 0
	if opp_boards_host != null:
		opp_boards_host.size_flags_vertical = (
			Control.SIZE_SHRINK_BEGIN if extra_n > 0 else Control.SIZE_EXPAND_FILL
		)
	var opp_label := get_node_or_null("Shell/Main/ColOpp/OppLabel") as Label
	if opp_label != null:
		opp_label.text = "OPPONENTS" if count > 1 else "OPPONENT"
	var facts := get_node_or_null("Shell/Main/ColOpp/Facts") as Control
	if facts == null:
		facts = get_node_or_null("Shell/Main/ColOpp/FactsMargin/Facts") as Control
	if facts != null:
		var show_facts := extra_n == 0
		facts.visible = show_facts
		var wrap := facts.get_parent()
		if wrap != null and wrap.name == "FactsMargin":
			wrap.visible = show_facts
	return all_opponent_panels()


func all_opponent_panels() -> Array:
	var out: Array = []
	if opponent_panel != null:
		out.append(opponent_panel)
	for panel in _extra_plaques:
		if panel is PlayerPanel and (panel as CanvasItem).visible:
			out.append(panel)
	return out


func set_extra_board_caption(index: int, text: String) -> void:
	if index < 0 or index >= _extra_board_rows.size():
		return
	var row := _extra_board_rows[index] as Control
	if row == null:
		return
	var tag := row.get_node_or_null("SeatTag") as Label
	if tag != null:
		tag.text = text.to_upper()


func _ensure_roster_hosts() -> void:
	if _extra_plaque_host != null:
		return
	var col := get_node_or_null("Shell/Main/ColOpp") as Control
	if col != null and opponent_panel != null and col.get_node_or_null("ExtraPlaqueScroll") == null:
		_extra_plaque_scroll = ScrollContainer.new()
		_extra_plaque_scroll.name = "ExtraPlaqueScroll"
		_extra_plaque_scroll.visible = false
		_extra_plaque_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_extra_plaque_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
		_extra_plaque_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		_extra_plaque_host = VBoxContainer.new()
		_extra_plaque_host.name = "ExtraPlaques"
		_extra_plaque_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_extra_plaque_scroll.add_child(_extra_plaque_host)
		col.add_child(_extra_plaque_scroll)
		col.move_child(_extra_plaque_scroll, opponent_panel.get_index() + 1)
	else:
		_extra_plaque_scroll = col.get_node_or_null("ExtraPlaqueScroll") as ScrollContainer if col != null else null
		if _extra_plaque_scroll != null:
			_extra_plaque_host = _extra_plaque_scroll.get_node_or_null("ExtraPlaques") as VBoxContainer
	if opp_boards_host == null:
		return
	var parent := opp_boards_host.get_parent()
	if parent == null:
		return
	if parent.name != "OppTerritory":
		var idx := opp_boards_host.get_index()
		var wrap := VBoxContainer.new()
		wrap.name = "OppTerritory"
		wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		wrap.size_flags_vertical = Control.SIZE_EXPAND_FILL
		wrap.add_theme_constant_override("separation", 10)
		parent.add_child(wrap)
		parent.move_child(wrap, idx)
		opp_boards_host.reparent(wrap)
		parent = wrap
	_extra_board_scroll = parent.get_node_or_null("ExtraBoardScroll") as ScrollContainer
	if _extra_board_scroll == null:
		_extra_board_scroll = ScrollContainer.new()
		_extra_board_scroll.name = "ExtraBoardScroll"
		_extra_board_scroll.visible = false
		_extra_board_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_extra_board_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
		_extra_board_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		_extra_board_host = VBoxContainer.new()
		_extra_board_host.name = "ExtraOppBoards"
		_extra_board_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_extra_board_host.add_theme_constant_override("separation", 8)
		_extra_board_scroll.add_child(_extra_board_host)
		parent.add_child(_extra_board_scroll)
	else:
		_extra_board_host = _extra_board_scroll.get_node_or_null("ExtraOppBoards") as VBoxContainer


func _spawn_extra_opponent() -> void:
	if _extra_plaque_host == null or _extra_board_host == null:
		return
	var panel: PlayerPanel = PlayerPanelScene.instantiate() as PlayerPanel
	panel.name = "OpponentPanel%d" % (_extra_plaques.size() + 2)
	_extra_plaque_host.add_child(panel)
	panel.set_hero_on_right(true)
	panel.drop_zone = "opp"
	var row := VBoxContainer.new()
	row.name = "OppRow%d" % (_extra_plaques.size() + 2)
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("separation", 2)
	var tag := Label.new()
	tag.name = "SeatTag"
	tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	tag.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ReadingRoom.apply_label(tag, ReadingRoom.mono(), 9, ReadingRoom.CHALK_3)
	row.add_child(tag)
	var boards_host := HBoxContainer.new()
	boards_host.name = "Boards"
	boards_host.alignment = BoxContainer.ALIGNMENT_CENTER
	boards_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(boards_host)
	_extra_board_host.add_child(row)
	_reparent_boards(panel, boards_host, true)
	_extra_plaques.append(panel)
	_extra_board_rows.append(row)


func _install_fx() -> void:
	fx = get_node_or_null("Fx") as TableFx
	if fx == null:
		fx = TableFx.new()
		fx.name = "Fx"
		add_child(fx)
	var feed := get_node_or_null("Shell/Main/ColAct/EventFeed") as Control
	if feed != null:
		_feed_list = feed.get_node_or_null("FeedList") as VBoxContainer
		if _feed_list == null:
			_feed_list = VBoxContainer.new()
			_feed_list.name = "FeedList"
			_feed_list.add_theme_constant_override("separation", 3)
			feed.add_child(_feed_list)
		var old_label := feed.get_node_or_null("EventFeedLabel") as Label
		if old_label:
			old_label.visible = false


func _on_center_draw(center: Control) -> void:
	if center == null:
		return
	var s := center.size
	var x := s.x * 0.5
	var spine_col := Color(0.937, 0.902, 0.831, 0.07)
	center.draw_line(Vector2(x, s.y * 0.08), Vector2(x, s.y * 0.92), spine_col, 1.0)
	var seam_host := center.get_node_or_null("SeamMargin") as Control
	if seam_host == null:
		seam_host = center.get_node_or_null("Seam") as Control
	if seam_host != null:
		var sy := seam_host.position.y + seam_host.size.y * 0.5
		var rule_col := Color(0.937, 0.902, 0.831, 0.14)
		center.draw_line(Vector2(20.0, sy), Vector2(s.x - 20.0, sy), rule_col, 1.0)


func _round_dots() -> void:
	_circle_mat = ReadingRoom.circle_shader()
	if pips:
		var children := pips.get_children()
		for child in children:
			if child is ColorRect and String(child.name).begins_with("P"):
				(child as ColorRect).material = _circle_mat
				(child as ColorRect).custom_minimum_size = Vector2(6, 6)
		# Add 13x1px connectors between the 5 pips if not present
		if pips.get_child_count() == 5:
			for idx in [4, 3, 2, 1]:
				var bar := ColorRect.new()
				bar.name = "S%d" % idx
				bar.custom_minimum_size = Vector2(13, 1)
				bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				bar.color = ReadingRoom.DOT
				bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
				pips.add_child(bar)
				pips.move_child(bar, idx)
	for pip in [pip_act_1, pip_act_2, pip_agg]:
		if pip:
			pip.material = _circle_mat
			pip.custom_minimum_size = Vector2(8, 8)


func _dock_inspector_tray(inspector: Control) -> void:
	# HTML #tray: centered, docks just above the 208px rail (bottom: 216px).
	inspector.anchor_left = 0.5
	inspector.anchor_right = 0.5
	inspector.anchor_top = 1.0
	inspector.anchor_bottom = 1.0
	inspector.offset_left = -360.0
	inspector.offset_right = 360.0
	inspector.offset_top = -428.0
	inspector.offset_bottom = -220.0
	inspector.z_index = 22
	inspector.mouse_filter = Control.MOUSE_FILTER_IGNORE


func _hatch_discard() -> void:
	var pile := get_node_or_null("Shell/Main/Center/Seam/Discard/Pile") as ColorRect
	if pile == null:
		return
	# ColorRect paints after its draw signal, so a canvas shader is the hatch.
	# HTML: repeating-linear-gradient(135deg, #3f382c 0 2px, pit 2px 5px).
	var sh := Shader.new()
	sh.code = """shader_type canvas_item;
void fragment() {
	vec2 p = UV * vec2(26.0, 34.0);
	float band = mod(p.x - p.y, 5.0);
	vec3 pit = vec3(0.149, 0.129, 0.098);
	vec3 ink = vec3(0.247, 0.220, 0.173);
	vec3 col = band < 2.0 ? ink : pit;
	float edge = min(min(p.x, p.y), min(26.0 - p.x, 34.0 - p.y));
	if (edge < 1.0) {
		col = ink;
	}
	COLOR = vec4(col, 1.0);
}
"""
	var mat := ShaderMaterial.new()
	mat.shader = sh
	pile.material = mat


func _style_chrome() -> void:
	_col_opp = get_node_or_null("Shell/Main/ColOpp") as Control
	_col_act = get_node_or_null("Shell/Main/ColAct") as Control
	_lock_column(_col_opp, 224.0)
	_lock_column(_col_act, 252.0)
	if _col_opp:
		_col_opp.resized.connect(_sync_chrome_fills)
	if _col_act:
		_col_act.resized.connect(_sync_chrome_fills)
	resized.connect(_sync_chrome_fills)
	_sync_chrome_fills()
	mark.text = "Nerdi"
	mark.add_theme_font_override("font", ReadingRoom.serif())
	mark.add_theme_font_size_override("font_size", 18)
	mark.add_theme_color_override("font_color", ReadingRoom.CHALK)
	var em := mark.get_parent().get_node_or_null("MarkEm") as Label
	if em == null and mark.get_parent() != null:
		em = Label.new()
		em.name = "MarkEm"
		em.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		mark.get_parent().add_child(em)
		mark.get_parent().move_child(em, mark.get_index() + 1)
	if em:
		em.text = "card"
		em.add_theme_font_override("font", ReadingRoom.serif_italic())
		em.add_theme_font_size_override("font_size", 18)
		em.add_theme_color_override("font_color", ReadingRoom.BRASS)
	for chip in [seat_chip, turn_chip, get_node_or_null("Shell/TopBar/ModeBadge") as Label]:
		if chip == null:
			continue
		chip.add_theme_font_override("font", ReadingRoom.mono())
		chip.add_theme_font_size_override("font_size", 10)
		chip.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
	var top_bar := get_node_or_null("Shell/TopBar") as HBoxContainer
	if top_bar and top_bar.get_node_or_null("SoundButton") == null:
		var sound_btn := Button.new()
		sound_btn.name = "SoundButton"
		sound_btn.text = "✕" if Sfx.muted else "♪"
		sound_btn.tooltip_text = "Toggle sound"
		sound_btn.custom_minimum_size = Vector2(32, 32)
		sound_btn.focus_mode = Control.FOCUS_NONE
		sound_btn.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
		sound_btn.add_theme_color_override("font_hover_color", ReadingRoom.CHALK)
		var icon_sb := StyleBoxFlat.new()
		icon_sb.bg_color = Color(0, 0, 0, 0)
		icon_sb.set_corner_radius_all(4)
		icon_sb.set_border_width_all(1)
		icon_sb.border_color = Color(0, 0, 0, 0)
		var icon_hov := icon_sb.duplicate() as StyleBoxFlat
		icon_hov.bg_color = ReadingRoom.PANEL_3
		icon_hov.border_color = ReadingRoom.LINE_LIT
		sound_btn.add_theme_stylebox_override("normal", icon_sb)
		sound_btn.add_theme_stylebox_override("hover", icon_hov)
		sound_btn.add_theme_stylebox_override("pressed", icon_hov)
		sound_btn.add_theme_stylebox_override("focus", icon_sb)
		sound_btn.pressed.connect(func() -> void:
			var is_muted := Sfx.toggle_mute()
			sound_btn.text = "✕" if is_muted else "♪"
		)
		top_bar.add_child(sound_btn)
		var win_btn := top_bar.get_node_or_null("WindowButton")
		if win_btn != null:
			top_bar.move_child(sound_btn, win_btn.get_index())
	pr_phase.add_theme_font_override("font", ReadingRoom.mono_medium())
	pr_phase.add_theme_font_size_override("font_size", 11)
	pr_phase.add_theme_color_override("font_color", ReadingRoom.BRASS)
	pr_phase.uppercase = true
	pr_sub.add_theme_font_override("font", ReadingRoom.sans())
	pr_sub.add_theme_font_size_override("font_size", 11)
	pr_sub.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
	headline.bbcode_enabled = true
	headline.scroll_active = false
	headline.fit_content = true
	headline.autowrap_mode = TextServer.AUTOWRAP_OFF
	headline.selection_enabled = false
	headline.shortcut_keys_enabled = false
	headline.mouse_filter = Control.MOUSE_FILTER_IGNORE
	headline.add_theme_font_override("normal_font", ReadingRoom.serif())
	headline.add_theme_font_override("bold_font", ReadingRoom.serif_bold())
	headline.add_theme_font_size_override("normal_font_size", 19)
	headline.add_theme_font_size_override("bold_font_size", 19)
	headline.add_theme_color_override("default_color", ReadingRoom.CHALK)
	hint.add_theme_font_override("font", ReadingRoom.mono())
	hint.add_theme_font_size_override("font_size", 10)
	hint.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
	turn_flag.add_theme_font_override("font", ReadingRoom.mono())
	turn_flag.add_theme_font_size_override("font_size", 10)
	turn_flag.uppercase = true
	turn_flag.add_theme_constant_override("letter_spacing", 2)
	if fuse_text:
		fuse_text.add_theme_font_override("font", ReadingRoom.sans())
		fuse_text.add_theme_font_size_override("font_size", 11)
		fuse_text.add_theme_color_override("font_color", Color(0.890, 0.655, 0.620))
	var opp_label := get_node_or_null("Shell/Main/ColOpp/OppLabel") as Label
	if opp_label:
		opp_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
		ReadingRoom.apply_label(opp_label, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)
		var lab_pad := StyleBoxEmpty.new()
		lab_pad.content_margin_left = 18
		lab_pad.content_margin_right = 18
		opp_label.add_theme_stylebox_override("normal", lab_pad)
	var feed_title := get_node_or_null("Shell/Main/ColAct/FeedTitle") as Label
	if feed_title:
		feed_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
		ReadingRoom.apply_label(feed_title, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)
		var ft_pad := StyleBoxEmpty.new()
		ft_pad.content_margin_left = 18
		ft_pad.content_margin_right = 18
		feed_title.add_theme_stylebox_override("normal", ft_pad)
	var event_feed := get_node_or_null("Shell/Main/ColAct/EventFeed") as PanelContainer
	if event_feed:
		var ef_sb := StyleBoxEmpty.new()
		ef_sb.content_margin_left = 18
		ef_sb.content_margin_right = 18
		event_feed.add_theme_stylebox_override("panel", ef_sb)
	var fuse := get_node_or_null("Shell/Main/ColAct/Fuse") as Control
	if fuse and fuse.get_parent() != null and fuse.get_parent().name != "FuseMargin":
		var fhost := fuse.get_parent()
		var fidx := fuse.get_index()
		var fmargin := MarginContainer.new()
		fmargin.name = "FuseMargin"
		fmargin.size_flags_horizontal = Control.SIZE_FILL
		fmargin.size_flags_vertical = Control.SIZE_SHRINK_END | Control.SIZE_EXPAND
		fmargin.add_theme_constant_override("margin_left", 18)
		fmargin.add_theme_constant_override("margin_right", 18)
		fmargin.add_theme_constant_override("margin_bottom", 22)
		fhost.add_child(fmargin)
		fhost.move_child(fmargin, fidx)
		fuse.reparent(fmargin)
		fuse.size_flags_vertical = Control.SIZE_SHRINK_END
	var facts := get_node_or_null("Shell/Main/ColOpp/Facts") as Control
	if facts:
		facts.clip_contents = true
		_inset_facts(facts)
	var center := get_node_or_null("Shell/Main/Center") as Control
	if center and not center.draw.is_connected(_on_center_draw):
		center.draw.connect(_on_center_draw.bind(center))
		center.resized.connect(center.queue_redraw)
	var seam := get_node_or_null("Shell/Main/Center/Seam") as Control
	if seam and seam.get_parent() != null and seam.get_parent().name != "SeamMargin":
		var shost := seam.get_parent()
		var sidx := seam.get_index()
		var smargin := MarginContainer.new()
		smargin.name = "SeamMargin"
		smargin.size_flags_horizontal = Control.SIZE_FILL
		smargin.add_theme_constant_override("margin_left", 28)
		smargin.add_theme_constant_override("margin_right", 28)
		shost.add_child(smargin)
		shost.move_child(smargin, sidx)
		seam.reparent(smargin)
	var main := get_node_or_null("Shell/Main") as HBoxContainer
	if main:
		main.add_theme_constant_override("separation", 0)
	var waiting := get_node_or_null("WaitingCenter/WaitingPanel") as Control
	if waiting:
		ReadingRoom.dress_sheet(waiting, 4.0)
		waiting.clip_contents = false
		ReadingRoom.pad_vbox(waiting.get_node_or_null("WaitingBox") as BoxContainer, 32, 24)
	var inspector := get_node_or_null("CardInspector") as Control
	if inspector:
		_dock_inspector_tray(inspector)
		ReadingRoom.dress_sheet(inspector, 3.0)
		inspector.clip_contents = false
		ReadingRoom.pad_vbox(inspector.get_node_or_null("InspectorBox") as BoxContainer, 20, 16)
		var box := inspector.get_node_or_null("InspectorBox")
		if box:
			var sigil := box.get_node_or_null("InspectorSigil") as Label
			var iname := box.get_node_or_null("InspectorName") as Label
			var meta := box.get_node_or_null("InspectorMeta") as Label
			var effect := box.get_node_or_null("InspectorEffect") as Label
			var hint := box.get_node_or_null("InspectorHint") as Label
			if sigil:
				ReadingRoom.apply_label(sigil, ReadingRoom.serif_italic(), 36, ReadingRoom.RED)
			if iname:
				ReadingRoom.apply_label(iname, ReadingRoom.serif_bold(), 21, ReadingRoom.INK)
			if meta:
				ReadingRoom.apply_label(meta, ReadingRoom.mono(), 10, ReadingRoom.INK_3)
				meta.uppercase = true
			if effect:
				ReadingRoom.apply_label(effect, ReadingRoom.sans(), 12, ReadingRoom.INK_2)
			if hint:
				ReadingRoom.apply_label(hint, ReadingRoom.mono(), 11, ReadingRoom.BRASS_2)
	var target := get_node_or_null("Shell/Main/Center/TargetBar") as Control
	if target:
		ReadingRoom.dress_paper(target, 3.0, 0.0, 0.0, 0.0)
		target.clip_contents = false
	var dim := get_node_or_null("DefenseDim") as ColorRect
	if dim:
		dim.material = ReadingRoom.scrim_material()
		dim.color = Color(1, 1, 1, 1)
		dim.modulate.a = 0.0
	var cons := get_node_or_null("Shell/Main/Center/ConstructionPanel") as Control
	if cons:
		cons.visible = false


func set_table_state(phase: String, is_local_turn: bool, danger_on: bool, stall: int, seconds_left: int, seconds_total: int) -> void:
	table_phase = phase
	table_turn_you = is_local_turn
	danger.visible = danger_on
	if not danger_on:
		danger.modulate.a = 0.0
	if clock:
		clock.set_seconds(float(seconds_left), float(maxi(1, seconds_total)))
	_paint_pips(phase)
	_paint_fuse(stall)
	pr_phase.text = phase
	if phase != _last_phase_text:
		if _last_phase_text != "":
			_phase_pop()
		_last_phase_text = phase
	var who := "your move" if is_local_turn else "their move"
	# The clock holds the live seconds. This line is the phase budget.
	if seconds_total > 0:
		pr_sub.text = "%s · %ds phase" % [who, seconds_total]
	else:
		pr_sub.text = "%s · untimed" % who
	turn_flag.text = who
	turn_flag.add_theme_color_override("font_color", ReadingRoom.BRASS if is_local_turn else Color(0.851, 0.459, 0.416))
	if who != _last_flag:
		_flag_pop()
		_last_flag = who
	_prompt_changed()
	if econ:
		econ.visible = phase == "play" and is_local_turn
	_arm_decks(phase == "draw" and is_local_turn)


func set_econ(actions_left: int, aggressive_left: int) -> void:
	if pip_act_1:
		pip_act_1.color = ReadingRoom.DOT if actions_left < 2 else ReadingRoom.BRASS
	if pip_act_2:
		pip_act_2.color = ReadingRoom.DOT if actions_left < 1 else ReadingRoom.BRASS
	if pip_agg:
		pip_agg.color = ReadingRoom.DOT if aggressive_left < 1 else ReadingRoom.RED_2


func set_opponent_facts(hand_n: int, live: int, total: int, trap_set: bool, iso_left: int, stall: int) -> void:
	if opp_hand_n:
		opp_hand_n.text = str(hand_n)
	if opp_live:
		opp_live.text = "%d / %d" % [live, total]
	if opp_trap:
		opp_trap.text = "armed" if trap_set else "none"
	if opp_iso:
		opp_iso.text = ("%d left" % iso_left) if iso_left > 0 else "—"
		opp_iso.add_theme_color_override("font_color", ReadingRoom.BRASS if iso_left > 0 else ReadingRoom.CHALK_2)
	if opp_eval:
		opp_eval.text = "this turn" if stall == 0 else "%d ago" % stall
	if opp_mini:
		var shown := mini(hand_n, 8)
		while opp_mini.get_child_count() < shown:
			var pip := Panel.new()
			pip.custom_minimum_size = Vector2(12, 17)
			pip.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var box := StyleBoxFlat.new()
			box.bg_color = ReadingRoom.DOT
			box.set_corner_radius_all(1)
			box.corner_detail = 4
			box.anti_aliasing = true
			box.set_border_width_all(1)
			box.border_color = ReadingRoom.LINE_LIT
			pip.add_theme_stylebox_override("panel", box)
			opp_mini.add_child(pip)
			pip.modulate.a = 0.0
			var tw := pip.create_tween()
			tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			tw.tween_property(pip, "modulate:a", 1.0, 0.4)
		for i in opp_mini.get_child_count():
			(opp_mini.get_child(i) as CanvasItem).visible = i < shown


func set_discard_count(n: int) -> void:
	if discard_n:
		discard_n.text = str(n)


func set_mode_and_turn(mode_label: String, turn_index: int, seat_text: String) -> void:
	turn_chip.text = "TURN %d" % turn_index
	seat_chip.text = seat_text.to_upper()
	var mode_badge := get_node_or_null("Shell/TopBar/ModeBadge") as Label
	if mode_badge:
		mode_badge.text = mode_label.to_upper()


func _paint_pips(phase: String) -> void:
	if pips == null:
		return
	var idx := PHASE_ORDER.find(phase)
	var n := 0
	for child in pips.get_children():
		if child is ColorRect and String(child.name).begins_with("P"):
			var pip := child as ColorRect
			if n == idx:
				pip.color = ReadingRoom.BRASS
				if idx != _last_pip:
					_pip_land(pip)
			elif n < idx:
				pip.color = ReadingRoom.BRASS_2
			else:
				pip.color = ReadingRoom.DOT
			n += 1
	_last_pip = idx


func _pip_land(pip: Control) -> void:
	pip.pivot_offset = pip.size * 0.5
	pip.scale = Vector2.ZERO
	var tw := pip.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(pip, "scale", Vector2(1.5, 1.5), 0.18)
	tw.tween_property(pip, "scale", Vector2(1.15, 1.15), 0.16)


func set_prompt(head: String, sub: String, _warn := false) -> void:
	if headline:
		headline.visible = true
		if headline.text != head:
			headline.text = head
	if hint:
		hint.visible = sub != ""
		hint.text = sub
		hint.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
	_prompt_changed()


func _prompt_host() -> Control:
	var node: Node = headline
	while node != null:
		if node.name == "Prompt" and node is Control:
			return node as Control
		node = node.get_parent()
	return null


func _prompt_changed() -> void:
	if headline == null:
		return
	var key := headline.text
	if key == _last_headline:
		return
	_last_headline = key
	var shot := get_tree() != null and get_tree().current_scene != null \
		and String(get_tree().current_scene.scene_file_path).contains("screenshot")
	if shot:
		return
	var prompt := _prompt_host()
	if prompt == null:
		return
	prompt.clip_contents = true
	if _prompt_sweep == null or not is_instance_valid(_prompt_sweep):
		_prompt_sweep = ColorRect.new()
		_prompt_sweep.name = "PromptSweep"
		_prompt_sweep.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_prompt_sweep.color = Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, 0.16)
		prompt.add_child(_prompt_sweep)
	_prompt_sweep.set_anchors_preset(Control.PRESET_FULL_RECT)
	_prompt_sweep.offset_left = 0
	_prompt_sweep.offset_top = 0
	_prompt_sweep.offset_right = 0
	_prompt_sweep.offset_bottom = 0
	_prompt_sweep.position.x = -prompt.size.x
	_prompt_sweep.size = prompt.size
	_prompt_sweep.visible = true
	var tw := _prompt_sweep.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(_prompt_sweep, "position:x", prompt.size.x, 0.32)
	tw.tween_callback(func() -> void:
		if is_instance_valid(_prompt_sweep):
			_prompt_sweep.visible = false
	)


func _phase_pop() -> void:
	if pr_phase == null:
		return
	pr_phase.pivot_offset = pr_phase.size * 0.5
	if pr_phase.pivot_offset == Vector2.ZERO:
		pr_phase.pivot_offset = Vector2(24, 8)
	pr_phase.scale = Vector2(0.86, 0.86)
	var tw := pr_phase.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(pr_phase, "scale", Vector2(1.08, 1.08), 0.14)
	tw.tween_property(pr_phase, "scale", Vector2.ONE, 0.12)


func _flag_pop() -> void:
	if turn_flag == null:
		return
	turn_flag.pivot_offset = turn_flag.size * 0.5
	turn_flag.scale = Vector2(0.82, 0.82)
	turn_flag.modulate.a = 0.3
	var tw := turn_flag.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(turn_flag, "scale", Vector2(1.06, 1.06), 0.22)
	tw.parallel().tween_property(turn_flag, "modulate:a", 1.0, 0.16)
	tw.tween_property(turn_flag, "scale", Vector2.ONE, 0.16)


func _dress_deck_faces_early() -> void:
	for btn in _deck_buttons():
		if not btn.has_meta("deck_key"):
			btn.set_meta("deck_key", _deck_key(btn))
		_dress_deck_face(btn)


func _arm_decks(drawable: bool) -> void:
	var row := get_node_or_null("Shell/RailBar/DeckButtons/DrawButtonRow") as Control
	if row == null:
		return
	row.clip_contents = false
	var meta := get_node_or_null("Shell/RailBar/DeckButtons/DrawMetaRow") as Control
	if meta:
		meta.visible = false
	var rising := drawable and not _deck_drawable
	for btn in _deck_buttons():
		if not btn.has_meta("deck_key"):
			btn.set_meta("deck_key", _deck_key(btn))
		if not btn.has_meta("deck_mounted"):
			_mount_deck(btn)
		_paint_deck(btn)
		btn.clip_contents = false
		btn.disabled = false
		var body := btn.get_parent() as Control
		var piled := body != null and body.name == "DeckBody"
		if piled:
			body.mouse_filter = Control.MOUSE_FILTER_STOP if drawable else Control.MOUSE_FILTER_IGNORE
			btn.mouse_filter = Control.MOUSE_FILTER_IGNORE
			if not drawable and not bool(btn.get_meta("deck_hovering", false)):
				body.position = Vector2.ZERO
			if rising:
				ReadingRoom.paper_land(body)
		else:
			btn.mouse_filter = Control.MOUSE_FILTER_STOP if drawable else Control.MOUSE_FILTER_IGNORE
			if rising:
				ReadingRoom.paper_land(btn)
	_deck_drawable = drawable


func _paint_deck(btn: Button) -> void:
	# HTML idle decks stay cream paper at 0.4 opacity — never the pit StyleBox.
	ReadingRoom.dress_paper(btn, 3.0, 3.0, 9.0, 0.0)
	var edge := _deck_edge(btn)
	var stripe := btn.get_node_or_null("PaperStripe") as ColorRect
	if stripe:
		stripe.color = edge
	var glyph := btn.get_node_or_null("DeckFace/Glyph") as Label
	if glyph:
		glyph.add_theme_color_override("font_color", edge)
	btn.add_theme_color_override("font_color", edge)
	btn.add_theme_color_override("font_hover_color", edge)
	btn.add_theme_color_override("font_pressed_color", edge)
	btn.add_theme_color_override("font_disabled_color", edge)


func _deck_mat(btn: Control) -> ShaderMaterial:
	if btn != null and btn.has_meta("paper_mat"):
		return btn.get_meta("paper_mat") as ShaderMaterial
	var stock := btn.get_node_or_null("PaperStock") as ColorRect if btn != null else null
	if stock == null:
		return null
	return stock.material as ShaderMaterial


func _on_deck_hover(btn: Button, on: bool) -> void:
	if btn.disabled or not _deck_drawable:
		return
	# HTML: translateY(-6px) on the whole pile, including the caption.
	var body := btn.get_parent() as Control
	var host: Control = btn
	if body != null and body.name == "DeckBody":
		host = body
	ReadingRoom.lift_y(host, -6.0 if on else 0.0, 0.2)
	btn.set_meta("deck_hovering", on)


func _on_deck_body_input(event: InputEvent, btn: Button) -> void:
	if not _deck_drawable or btn.disabled:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.pressed and mb.button_index == MOUSE_BUTTON_LEFT:
			var body := btn.get_parent() as Control
			if body != null:
				body.accept_event()
			btn.pressed.emit()


func clear_log() -> void:
	if _feed_list == null:
		return
	for child in _feed_list.get_children():
		_feed_list.remove_child(child)
		child.queue_free()


func append_log(line: String) -> void:
	if _feed_list == null or line == "":
		return
	var ln := Label.new()
	ln.text = line
	ln.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	ReadingRoom.apply_label(ln, ReadingRoom.sans(), 12, ReadingRoom.CHALK)
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.border_width_left = 2
	sb.border_color = ReadingRoom.BRASS
	sb.content_margin_left = 10
	sb.content_margin_top = 7
	sb.content_margin_bottom = 7
	sb.content_margin_right = 9
	ln.add_theme_stylebox_override("normal", sb)
	_feed_list.add_child(ln)
	_feed_list.move_child(ln, 0)
	while _feed_list.get_child_count() > 6:
		var old := _feed_list.get_child(_feed_list.get_child_count() - 1)
		_feed_list.remove_child(old)
		old.queue_free()
	for i in _feed_list.get_child_count():
		var child := _feed_list.get_child(i) as Label
		if child == null:
			continue
		var box := child.get_theme_stylebox("normal").duplicate() as StyleBoxFlat
		if box:
			box.border_color = ReadingRoom.BRASS if i == 0 else Color(0.937, 0.902, 0.831, 0.12)
			child.add_theme_stylebox_override("normal", box)
		child.add_theme_color_override("font_color", ReadingRoom.CHALK if i == 0 else ReadingRoom.CHALK_3)
	ln.modulate.a = 0.0
	ln.position.x = 8.0
	var tw := ln.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(ln, "modulate:a", 1.0, 0.28)
	tw.parallel().tween_property(ln, "position:x", 0.0, 0.28)


func _inset_facts(facts: Control) -> void:
	# HTML #col-opp padding is 22px 18px — values sit on wood, not the felt seam.
	if facts.get_parent() != null and facts.get_parent().name != "FactsMargin":
		var host := facts.get_parent()
		var idx := facts.get_index()
		var margin := host.get_node_or_null("FactsMargin") as MarginContainer
		if margin == null:
			margin = MarginContainer.new()
			margin.name = "FactsMargin"
			margin.size_flags_horizontal = Control.SIZE_FILL
			margin.add_theme_constant_override("margin_left", 18)
			margin.add_theme_constant_override("margin_right", 18)
			host.add_child(margin)
			host.move_child(margin, idx)
			facts.reparent(margin)
	facts.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	facts.clip_contents = true
	var heading := facts.get_node_or_null("FactsLabel") as Label
	if heading:
		heading.visible = true
		heading.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	for row in facts.get_children():
		if row is Label:
			var lab := row as Label
			lab.uppercase = true
			ReadingRoom.apply_label(lab, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)
		if row is HBoxContainer:
			var box := row as HBoxContainer
			box.clip_contents = true
			var stale := box.get_node_or_null("LPad")
			if stale:
				box.remove_child(stale)
				stale.queue_free()
			stale = box.get_node_or_null("RPad")
			if stale:
				box.remove_child(stale)
				stale.queue_free()
			for cell in box.get_children():
				var cell_lab := cell as Label
				if cell_lab == null:
					continue
				cell_lab.clip_text = true
				cell_lab.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
				if cell_lab.name == "K":
					cell_lab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					ReadingRoom.apply_label(cell_lab, ReadingRoom.sans(), 12, ReadingRoom.CHALK_3)
				else:
					cell_lab.size_flags_horizontal = Control.SIZE_SHRINK_END
					cell_lab.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
					ReadingRoom.apply_label(cell_lab, ReadingRoom.mono(), 11, ReadingRoom.CHALK_2)


func _lock_column(col: Control, width: float) -> void:
	if col == null:
		return
	col.custom_minimum_size = Vector2(width, 0)
	col.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	col.clip_contents = true
	if col.get_script() != WoodColumnScript:
		col.set_script(WoodColumnScript)
		col.set("lock_width", width)
	if not col.draw.is_connected(_on_col_draw):
		col.draw.connect(_on_col_draw.bind(col))
	col.queue_redraw()


func _on_col_draw(col: Control) -> void:
	if col == null:
		return
	col.draw_rect(Rect2(Vector2.ZERO, col.size), ReadingRoom.PANEL)


func _sync_chrome_fills() -> void:
	var left := get_node_or_null("ChromeLeft") as ColorRect
	var right := get_node_or_null("ChromeRight") as ColorRect
	if left != null and _col_opp != null:
		left.offset_right = maxf(224.0, _col_opp.size.x)
		left.color = ReadingRoom.PANEL
	if right != null and _col_act != null:
		right.offset_left = -maxf(252.0, _col_act.size.x)
		right.color = ReadingRoom.PANEL
	queue_redraw()


func _draw() -> void:
	_paint_column(_col_opp, true)
	_paint_column(_col_act, false)


func _paint_column(col: Control, right_edge: bool) -> void:
	if col == null or col.size.x < 4.0:
		return
	var gp := col.get_global_rect()
	var origin := get_global_rect().position
	var r := Rect2(gp.position - origin, gp.size)
	draw_rect(r, ReadingRoom.PANEL)
	var hair := Color(0.937, 0.902, 0.831, 0.055)
	var seam := Color(0, 0, 0, 0.6)
	if right_edge:
		draw_line(r.position + Vector2(1, 0), r.position + Vector2(1, r.size.y), hair, 1.0)
		draw_line(r.position + Vector2(r.size.x, 0), r.position + Vector2(r.size.x, r.size.y), seam, 1.0)
	else:
		draw_line(r.position + Vector2(r.size.x - 1, 0), r.position + Vector2(r.size.x - 1, r.size.y), hair, 1.0)
		draw_line(r.position, r.position + Vector2(0, r.size.y), seam, 1.0)


func _process(delta: float) -> void:
	if danger.visible:
		_danger_t += delta
		danger.modulate.a = 0.7 + 0.3 * sin(_danger_t * TAU / 2.8)
	if _deck_drawable:
		_deck_breathe_t += delta
		var pulse := 0.5 + 0.5 * sin(_deck_breathe_t * TAU / 2.0)
		for btn in _deck_buttons():
			var armed := bool(btn.get_meta("armed", false))
			ReadingRoom.tint_paper(btn, 0.0, 1.0 if armed else 0.40 + 0.60 * pulse)
			btn.scale = Vector2.ONE
			_apply_deck_alpha(btn)
	else:
		for btn in _deck_buttons():
			ReadingRoom.tint_paper(btn, 0.0, 0.0)
			btn.scale = Vector2.ONE
			_apply_deck_alpha(btn)
	_place_sides()


func _paint_fuse(stall: int) -> void:
	if fuse_text:
		fuse_text.text = "%d turns without an evaluation. At 5, everyone evaluates at once." % stall
	if fuse_bars == null:
		return
	var n := 0
	for child in fuse_bars.get_children():
		if child is ColorRect:
			(child as ColorRect).color = ReadingRoom.RED_2 if n < stall else ReadingRoom.DOT
			n += 1


func _deck_buttons() -> Array[Button]:
	var out: Array[Button] = []
	var row := get_node_or_null("Shell/RailBar/DeckButtons/DrawButtonRow")
	if row == null:
		return out
	for child in row.get_children():
		var found := _find_button(child)
		if found != null:
			out.append(found)
	return out


func _find_button(node: Node) -> Button:
	if node is Button:
		return node as Button
	for child in node.get_children():
		var found := _find_button(child)
		if found != null:
			return found
	return null


func _deck_key(btn: Button) -> String:
	if btn != null and btn.has_meta("deck_key"):
		return String(btn.get_meta("deck_key"))
	var nm := ""
	if btn != null:
		nm = btn.name
		var wrap := btn.get_parent()
		if wrap != null and bool(wrap.get_meta("lift_wrap", false)):
			nm = String(wrap.name)
	if nm.contains("Number"):
		return "number"
	if nm.contains("Action"):
		return "action"
	return "fcc"


func _deck_edge(btn: Button) -> Color:
	var key := _deck_key(btn)
	if key == "number":
		return ReadingRoom.EDGE_NUMBER
	if key == "action":
		return ReadingRoom.EDGE_ACTION
	return ReadingRoom.EDGE_FCC


func _deck_glyph(btn: Button) -> String:
	var key := _deck_key(btn)
	if key == "number":
		return "n"
	if key == "action":
		return "§"
	return "ƒ"


func _deck_caption(btn: Button) -> String:
	var key := _deck_key(btn)
	if key == "number":
		return "NUMBER"
	if key == "action":
		return "ACTION"
	return "FCC"


func _dress_deck_face(btn: Button) -> void:
	if btn == null or btn.get_node_or_null("DeckFace") != null:
		return
	btn.text = ""
	var face := Control.new()
	face.name = "DeckFace"
	face.mouse_filter = Control.MOUSE_FILTER_IGNORE
	face.set_anchors_preset(Control.PRESET_FULL_RECT)
	btn.add_child(face)
	var glyph := Label.new()
	glyph.name = "Glyph"
	glyph.text = _deck_glyph(btn)
	glyph.set_anchors_preset(Control.PRESET_FULL_RECT)
	glyph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	glyph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ReadingRoom.apply_label(glyph, ReadingRoom.serif_italic(), 26, _deck_edge(btn))
	face.add_child(glyph)


## Paper stack is the button. The name and count sit under it, on the rail,
## and the whole pile lifts together. The row keeps a fixed slot.
func _mount_deck(btn: Button) -> void:
	if btn == null or btn.has_meta("deck_mounted"):
		return
	btn.set_meta("deck_mounted", true)
	if not btn.has_meta("deck_key"):
		btn.set_meta("deck_key", _deck_key(btn))
	_dress_deck_face(btn)
	var parent := btn.get_parent() as Control
	if parent == null:
		return
	var idx := btn.get_index()
	var keep := String(btn.name)
	var wrap := Control.new()
	wrap.set_meta("lift_wrap", true)
	wrap.custom_minimum_size = Vector2(58, 114)
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.clip_contents = false
	parent.add_child(wrap)
	parent.move_child(wrap, idx)
	var body := Control.new()
	body.name = "DeckBody"
	body.custom_minimum_size = Vector2(58, 114)
	body.size = Vector2(58, 114)
	body.mouse_filter = Control.MOUSE_FILTER_IGNORE
	body.clip_contents = false
	body.set_meta("lift_rest", Vector2.ZERO)
	wrap.add_child(body)
	btn.reparent(body)
	btn.name = "LiftHost"
	wrap.name = keep
	btn.custom_minimum_size = Vector2(58, 76)
	btn.position = Vector2.ZERO
	btn.size = Vector2(58, 76)
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var name_l := Label.new()
	name_l.name = "DeckName"
	name_l.text = _deck_caption(btn)
	name_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	name_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	name_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	name_l.position = Vector2(0, 80)
	name_l.size = Vector2(58, 14)
	ReadingRoom.apply_label(name_l, ReadingRoom.mono(), 9, ReadingRoom.CHALK_3)
	name_l.add_theme_constant_override("letter_spacing", 1)
	body.add_child(name_l)
	var count := Label.new()
	count.name = "Count"
	count.text = "0"
	count.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	count.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	count.mouse_filter = Control.MOUSE_FILTER_IGNORE
	count.position = Vector2(0, 94)
	count.size = Vector2(58, 16)
	ReadingRoom.apply_label(count, ReadingRoom.mono_medium(), 12, ReadingRoom.CHALK_2)
	body.add_child(count)
	body.gui_input.connect(_on_deck_body_input.bind(btn))
	body.mouse_entered.connect(_on_deck_hover.bind(btn, true))
	body.mouse_exited.connect(_on_deck_hover.bind(btn, false))


func _apply_deck_alpha(btn: Button) -> void:
	var alpha := 0.4
	if _deck_drawable:
		alpha = 1.0
	var body := btn.get_parent() as CanvasItem
	if body != null and body.name == "DeckBody":
		body.modulate.a = alpha
		btn.modulate.a = 1.0
	else:
		btn.modulate.a = alpha


func _deck_count_label(btn: Button) -> Label:
	var body := btn.get_parent()
	if body != null:
		var outside := body.get_node_or_null("Count") as Label
		if outside != null:
			return outside
	return btn.get_node_or_null("DeckFace/Count") as Label


func set_deck_counts(fcc: int, number: int, action: int) -> void:
	var map := {"fcc": fcc, "number": number, "action": action}
	for btn in _deck_buttons():
		var count := _deck_count_label(btn)
		if count:
			count.text = str(int(map.get(_deck_key(btn), 0)))


func _ensure_side_labels() -> void:
	_side_opp = _make_side_label("SideOpp", "THEIR SIDE")
	_side_me = _make_side_label("SideMe", "YOUR SIDE")


func _make_side_label(node_name: String, text: String) -> Label:
	var lbl := Label.new()
	lbl.name = node_name
	lbl.text = text
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.rotation_degrees = -90.0
	# Shell is z 6 and paints the column over a label left at z 1.
	lbl.z_index = 12
	lbl.modulate.a = 0.55
	ReadingRoom.apply_label(lbl, ReadingRoom.mono(), 9, ReadingRoom.CHALK_3)
	lbl.add_theme_constant_override("letter_spacing", 2)
	add_child(lbl)
	return lbl


func _place_sides() -> void:
	var opp_host: Control = opp_boards_host
	if opp_host != null and opp_host.get_parent() != null and opp_host.get_parent().name == "OppTerritory":
		opp_host = opp_host.get_parent() as Control
	_place_side(_side_opp, opp_host)
	_place_side(_side_me, my_boards_host)


func _place_side(lbl: Label, host: Control) -> void:
	if lbl == null or host == null:
		return
	var show := host.is_visible_in_tree() and host.size.y > 20.0
	lbl.visible = show
	if not show:
		return
	var sz := lbl.get_minimum_size()
	if sz.x < 8.0:
		sz = Vector2(86, 12)
	lbl.size = sz
	lbl.pivot_offset = sz * 0.5
	var rect := host.get_global_rect()
	var center := Vector2(rect.position.x - 8.0 - sz.y * 0.5, rect.position.y + rect.size.y * 0.5)
	lbl.global_position = center - lbl.pivot_offset


func mark_armed_deck(deck: String) -> void:
	for btn in _deck_buttons():
		btn.set_meta("armed", deck != "" and _deck_key(btn) == deck)


func open_tray(kind: String, title: String, desc: String, note: String, confirm: String, enabled: bool) -> void:
	if stage != null and stage.has_method("open_tray"):
		stage.call("open_tray", kind, title, desc, note, confirm, enabled)


func close_tray() -> void:
	if stage != null and stage.has_method("close_tray"):
		stage.call("close_tray")


func set_tray_choices(ids: Array, labels: Array) -> void:
	if stage != null and stage.has_method("set_tray_choices"):
		stage.call("set_tray_choices", ids, labels)


func tray_choice() -> String:
	if stage != null and stage.has_method("tray_choice"):
		return String(stage.call("tray_choice"))
	return ""


func open_anchors(cards: Array, subtitle: String, confirm := "Evaluate") -> void:
	if stage != null and stage.has_method("open_anchors"):
		stage.call("open_anchors", cards, subtitle, confirm)


func close_anchors() -> void:
	if stage != null and stage.has_method("close_anchors"):
		stage.call("close_anchors")


func open_cinema(tag: String, title: String, sub: String, value_text: String, verdict: String, win: bool, lines: Array = [], expr := "") -> void:
	if stage != null and stage.has_method("open_cinema"):
		stage.call("open_cinema", tag, title, sub, value_text, verdict, win, lines, expr)


func open_duel(tag: String, title: String, sub: String, left: Dictionary, right: Dictionary) -> void:
	if stage != null and stage.has_method("open_duel"):
		stage.call("open_duel", tag, title, sub, left, right)


func settle_cinema(verdict: String, win: bool, updates: Array, subtitle := "") -> void:
	if stage != null and stage.has_method("settle_cinema"):
		stage.call("settle_cinema", verdict, win, updates, subtitle)


func cinema_open() -> bool:
	return stage != null and stage.has_method("cinema_open") and bool(stage.call("cinema_open"))


func close_cinema() -> void:
	if stage != null and stage.has_method("close_cinema"):
		stage.call("close_cinema")


func _ensure_stage_sheets() -> void:
	if stage != null and is_instance_valid(stage):
		return
	var sheets := StageSheetsScript.new()
	sheets.name = "StageSheets"
	add_child(sheets)
	stage = sheets
	sheets.tray_confirmed.connect(func() -> void: tray_confirmed.emit())
	sheets.tray_cancelled.connect(func() -> void: tray_cancelled.emit())
	sheets.anchor_chosen.connect(func(card_id: String) -> void: anchor_chosen.emit(card_id))
	sheets.anchors_closed.connect(func() -> void: anchors_closed.emit())
	sheets.cinema_closed.connect(func() -> void: cinema_closed.emit())


func _ensure_construction_sheet() -> void:
	if cons_sheet != null and is_instance_valid(cons_sheet):
		return
	var sheet = ConstructionSheetScript.new()
	sheet.name = "ConstructionSheet"
	add_child(sheet)
	cons_sheet = sheet
	if sheet.has_signal("submitted"):
		sheet.submitted.connect(func(board_id: String, expression: String) -> void:
			construction_submitted.emit(board_id, expression)
		)


func _dress_defense_sheet() -> void:
	var banner := get_node_or_null("DefenseCenter/DefenseBanner") as Control
	var col := get_node_or_null("DefenseCenter/DefenseBanner/DefenseCol") as VBoxContainer
	if banner == null or col == null:
		return
	banner.custom_minimum_size = Vector2(680, 520)
	banner.clip_contents = false
	ReadingRoom.dress_sheet(banner, 4.0)
	ReadingRoom.pad_vbox(col, 32, 24)
	col.add_theme_constant_override("separation", 10)
	_def_tag = col.get_node_or_null("DefTag") as Label
	if _def_tag:
		ReadingRoom.apply_label(_def_tag, ReadingRoom.mono(), 10, ReadingRoom.RED)
		_def_tag.uppercase = true
		_def_tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
		_def_tag.text = "defense phase · 15s"
	_def_title = col.get_node_or_null("DefTitle") as Label
	if _def_title == null:
		_def_title = Label.new()
		_def_title.name = "DefTitle"
		col.add_child(_def_title)
		col.move_child(_def_title, _def_tag.get_index() + 1 if _def_tag else 1)
	ReadingRoom.apply_label(_def_title, ReadingRoom.serif_bold(), 28, ReadingRoom.INK)
	_def_title.text = "Incoming attack"
	_def_sub = col.get_node_or_null("DefSub") as Label
	if _def_sub == null:
		_def_sub = Label.new()
		_def_sub.name = "DefSub"
		col.add_child(_def_sub)
		col.move_child(_def_sub, _def_title.get_index() + 1)
	ReadingRoom.apply_label(_def_sub, ReadingRoom.sans(), 13, ReadingRoom.INK_2)
	_def_sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_def_sub.custom_minimum_size = Vector2(560, 0)
	_def_sub.text = "One card may answer it — or take the hit."
	var timer_host := col.get_node_or_null("DefTimer") as ColorRect
	if timer_host == null:
		timer_host = ColorRect.new()
		timer_host.name = "DefTimer"
		timer_host.custom_minimum_size = Vector2(0, 6)
		timer_host.color = ReadingRoom.PAPER_3
		col.add_child(timer_host)
		col.move_child(timer_host, _def_sub.get_index() + 1)
	_def_timer = timer_host
	_def_fill = timer_host.get_node_or_null("DefFill") as ColorRect
	if _def_fill == null:
		_def_fill = ColorRect.new()
		_def_fill.name = "DefFill"
		_def_fill.set_anchors_preset(Control.PRESET_LEFT_WIDE)
		_def_fill.offset_right = 0
		_def_fill.color = ReadingRoom.RED
		timer_host.add_child(_def_fill)
	_def_cards = col.get_node_or_null("DefCards") as HBoxContainer
	if _def_cards == null:
		_def_cards = HBoxContainer.new()
		_def_cards.name = "DefCards"
		_def_cards.alignment = BoxContainer.ALIGNMENT_CENTER
		_def_cards.add_theme_constant_override("separation", 12)
		_def_cards.clip_contents = false
		col.add_child(_def_cards)
		col.move_child(_def_cards, timer_host.get_index() + 1)
	_def_note = col.get_node_or_null("DefNote") as Label
	if _def_note == null:
		_def_note = Label.new()
		_def_note.name = "DefNote"
		col.add_child(_def_note)
		col.move_child(_def_note, _def_cards.get_index() + 1)
	ReadingRoom.apply_label(_def_note, ReadingRoom.mono(), 12, ReadingRoom.INK_2)
	_def_note.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_def_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var row := col.get_node_or_null("DefenseRow") as HBoxContainer
	if row:
		row.alignment = BoxContainer.ALIGNMENT_CENTER
		var lab := row.get_node_or_null("DefenseLabel") as Label
		if lab:
			lab.visible = false
		var neg := row.get_node_or_null("NegateButton") as Button
		if neg:
			neg.visible = false
		var hit := row.get_node_or_null("DefensePassButton") as Button
		if hit:
			hit.text = "Take the hit"
			hit.visible = true
			_style_inkline_pass(hit)
	var bot := col.get_node_or_null("SheetPadBot")
	if bot:
		col.move_child(bot, col.get_child_count() - 1)


func _style_inkline_pass(button: Button) -> void:
	button.add_theme_font_override("font", ReadingRoom.mono_medium())
	button.add_theme_font_size_override("font_size", 10)
	button.add_theme_color_override("font_color", ReadingRoom.INK_2)
	var line := ReadingRoom.ink_button()
	line.border_color = Color(0.725, 0.678, 0.580)
	line.content_margin_left = 22
	line.content_margin_right = 22
	button.add_theme_stylebox_override("normal", line)
	var hover := line.duplicate() as StyleBoxFlat
	hover.bg_color = ReadingRoom.RECESS
	hover.border_color = ReadingRoom.INK_2
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("focus", line)
	button.add_theme_stylebox_override("disabled", ReadingRoom.paper_fill(4.0, 0.0, false, true))
	button.custom_minimum_size = Vector2(160, 44)


func set_defense_sheet(title: String, sub: String, note: String, seconds: int, total: int, cards: Array) -> void:
	if _def_title:
		_def_title.text = title
	if _def_sub:
		_def_sub.text = sub
	if _def_note:
		_def_note.text = note
	if _def_tag:
		_def_tag.text = "defense phase · %ds" % maxi(0, seconds)
	set_defense_timer(seconds, total)
	_fill_defense_cards(cards)


func set_defense_timer(seconds: int, total: int) -> void:
	if _def_tag:
		_def_tag.text = "defense phase · %ds" % maxi(0, seconds)
	if _def_timer == null or _def_fill == null:
		return
	var frac := 1.0
	if total > 0:
		frac = clampf(float(seconds) / float(total), 0.0, 1.0)
	var w := _def_timer.size.x
	if w < 2.0:
		w = 600.0
	_def_fill.offset_left = 0
	_def_fill.offset_right = w * frac
	_def_fill.color = ReadingRoom.RED.lerp(ReadingRoom.RED_2, 1.0 - frac)


func _fill_defense_cards(cards: Array) -> void:
	if _def_cards == null:
		return
	var sig := str(cards)
	if String(_def_cards.get_meta("sig", "")) == sig and _def_cards.get_child_count() == cards.size():
		return
	_def_cards.set_meta("sig", sig)
	for child in _def_cards.get_children():
		_def_cards.remove_child(child)
		child.queue_free()
	var i := 0
	for raw in cards:
		if typeof(raw) != TYPE_DICTIONARY:
			continue
		var card: Dictionary = raw
		var btn = CardButtonScript.new()
		btn.name = "DefCard_%s" % String(card.get("id", str(i)))
		btn.custom_minimum_size = Vector2(130, 182)
		_def_cards.add_child(btn)
		btn.set_card(card)
		var ok := bool(card.get("ok", true))
		btn.set_dimmed(not ok)
		btn.disabled = not ok
		if ok:
			btn.card_clicked.connect(func(cid: String) -> void:
				defense_card_picked.emit(cid)
			)
		btn.pivot_offset = Vector2(65, 91)
		var shot := get_tree() != null and get_tree().current_scene != null \
			and String(get_tree().current_scene.scene_file_path).contains("screenshot")
		if shot:
			btn.modulate.a = 1.0
			btn.scale = Vector2.ONE
		else:
			btn.modulate.a = 0.0
			btn.scale = Vector2(0.92, 0.92)
			var tw := btn.create_tween()
			tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			tw.tween_interval(0.07 * float(i))
			tw.tween_property(btn, "modulate:a", 1.0, 0.22)
			tw.parallel().tween_property(btn, "scale", Vector2.ONE, 0.4)
		i += 1


func clear_defense_cards() -> void:
	if _def_cards == null:
		return
	_def_cards.set_meta("sig", "")
	for child in _def_cards.get_children():
		_def_cards.remove_child(child)
		child.queue_free()
