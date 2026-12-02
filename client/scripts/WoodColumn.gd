## Left/right chrome columns. HTML #col-opp / #col-act are 224 / 252
## with overflow:hidden. A VBox otherwise grows with unclipped labels
## and spills fact values onto the felt.
extends VBoxContainer

@export var lock_width := 224.0


func _get_minimum_size() -> Vector2:
	var m := Vector2.ZERO
	var sep := get_theme_constant("separation")
	var vis := 0
	for child in get_children():
		var ctl := child as Control
		if ctl == null or not ctl.visible or ctl.top_level:
			continue
		var cm := ctl.get_combined_minimum_size()
		m.y += cm.y
		vis += 1
	if vis > 1:
		m.y += float(sep) * float(vis - 1)
	m.x = lock_width
	return m
