## Sfx — procedural sound effects, zero assets (wave-20 art/sound pass).
##
## One AudioStreamGenerator player pool: every call to play() synthesizes a
## note sequence (sine / saw / noise with exponential-decay envelopes) into
## PCM frames pushed into the next free generator's buffer. Overlapping
## events round-robin across POOL_SIZE players instead of cutting each
## other off. Everything is generated at runtime — no .wav/.ogg files.
##
## Tones are deliberately short + quiet: this is a card game's feedback
## layer, not a soundtrack. Frequencies use just-intoned intervals off a
## C5-ish base so the arpeggios read as "win" and the saw descents as
## "fizzle" without any audio assets.

extends Node

const MIX_RATE := 22050.0
const POOL_SIZE := 4
const MASTER_GAIN := 0.22

## name -> [{f: hz, d: sec, v: 0..1, w: "sine"|"saw"|"noise"}]
const NOTES: Dictionary = {
	"click":     [{ f = 660.0, d = 0.035, v = 0.35, w = "sine" }],
	"summon":    [{ f = 392.0, d = 0.04, v = 0.4, w = "sine" }, { f = 784.0, d = 0.09, v = 0.45, w = "sine" }],
	"draw":      [{ f = 392.0, d = 0.045, v = 0.4, w = "sine" }],
	"card_play": [{ f = 523.25, d = 0.06, v = 0.5, w = "sine" }],
	"build":     [{ f = 392.0, d = 0.05, v = 0.45, w = "sine" }, { f = 523.25, d = 0.08, v = 0.45, w = "sine" }],
	"eval":      [{ f = 523.25, d = 0.07, v = 0.5, w = "sine" }, { f = 659.25, d = 0.07, v = 0.5, w = "sine" }, { f = 784.0, d = 0.13, v = 0.55, w = "sine" }],
	"eval_bad":  [{ f = 220.0, d = 0.13, v = 0.5, w = "saw" }],
	"fizzle":    [{ f = 220.0, d = 0.10, v = 0.45, w = "saw" }, { f = 174.6, d = 0.15, v = 0.45, w = "saw" }],
	"attack":    [{ f = 110.0, d = 0.14, v = 0.8, w = "noise" }],
	"shield":    [{ f = 880.0, d = 0.05, v = 0.45, w = "sine" }, { f = 659.25, d = 0.09, v = 0.4, w = "sine" }],
	"trap":      [{ f = 196.0, d = 0.06, v = 0.4, w = "sine" }],
	"trap_fire": [{ f = 987.77, d = 0.06, v = 0.5, w = "sine" }, { f = 740.0, d = 0.11, v = 0.45, w = "sine" }],
	"showdown":  [{ f = 523.25, d = 0.07, v = 0.5, w = "saw" }, { f = 440.0, d = 0.07, v = 0.5, w = "saw" }, { f = 349.23, d = 0.12, v = 0.5, w = "saw" }],
	"phase":     [{ f = 660.0, d = 0.035, v = 0.18, w = "sine" }],
	"error":     [{ f = 180.0, d = 0.11, v = 0.4, w = "saw" }],
	"win":       [{ f = 523.25, d = 0.09, v = 0.55, w = "sine" }, { f = 659.25, d = 0.09, v = 0.55, w = "sine" }, { f = 784.0, d = 0.09, v = 0.55, w = "sine" }, { f = 1046.5, d = 0.28, v = 0.6, w = "sine" }],
	"lose":      [{ f = 392.0, d = 0.10, v = 0.5, w = "sine" }, { f = 329.63, d = 0.10, v = 0.5, w = "sine" }, { f = 261.63, d = 0.26, v = 0.5, w = "sine" }],
	"draw_game": [{ f = 440.0, d = 0.14, v = 0.45, w = "sine" }, { f = 415.3, d = 0.20, v = 0.45, w = "sine" }],
}

var _players: Array[AudioStreamPlayer] = []
var _next := 0
var muted := false


func toggle_mute() -> bool:
	muted = not muted
	return muted


func _ready() -> void:
	for i in POOL_SIZE:
		var gen := AudioStreamGenerator.new()
		gen.mix_rate = MIX_RATE
		gen.buffer_length = 0.6
		var player := AudioStreamPlayer.new()
		player.stream = gen
		player.bus = "Master"
		add_child(player)
		player.play()
		_players.append(player)


## Synthesize `name`'s note sequence and queue it on the next pool player.
## Unknown names are ignored — callers can forward new event types freely.
func play(effect_name: String) -> void:
	if muted:
		return
	var seq: Array = NOTES.get(effect_name, [])
	if seq.is_empty() or _players.is_empty():
		return
	var frames := PackedVector2Array()
	for note in seq:
		_append_note(frames, float(note.f), float(note.d), float(note.v), String(note.w))
	var player: AudioStreamPlayer = _players[_next % _players.size()]
	_next += 1
	var playback := player.get_stream_playback() as AudioStreamGeneratorPlayback
	if playback == null:
		return
	# If this player is still draining an older effect, drop rather than clip.
	if playback.get_frames_available() < frames.size():
		return
	playback.push_buffer(frames)


func _append_note(frames: PackedVector2Array, freq: float, dur: float, vol: float, wave: String) -> void:
	var count := int(MIX_RATE * dur)
	var attack: int = maxi(1, int(MIX_RATE * 0.004))  # 4ms ramp kills click artifacts
	var rng := RandomNumberGenerator.new()
	for i in count:
		var t := float(i) / MIX_RATE
		var env := minf(float(i) / attack, 1.0) * exp(-3.0 * t / dur)
		var sample := 0.0
		match wave:
			"saw":
				var ph := fmod(t * freq, 1.0)
				sample = (2.0 * ph - 1.0) * 0.6  # tamed saw — softer than raw
			"noise":
				sample = rng.randf_range(-1.0, 1.0) * exp(-6.0 * t / dur)
			_:
				sample = sin(TAU * freq * t)
		var v := sample * env * vol * MASTER_GAIN
		frames.append(Vector2(v, v))
