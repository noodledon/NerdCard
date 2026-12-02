shader_type canvas_item;
render_mode unshaded, blend_mix;

uniform vec4 paper : source_color = vec4(0.961, 0.929, 0.867, 1.0);
uniform vec4 paper2 : source_color = vec4(0.925, 0.886, 0.804, 1.0);
uniform vec4 paper3 : source_color = vec4(0.871, 0.827, 0.729, 1.0);
uniform vec4 ink : source_color = vec4(0.133, 0.114, 0.086, 1.0);
uniform vec4 stripe : source_color = vec4(0.263, 0.388, 0.427, 1.0);
uniform vec4 glow : source_color = vec4(0.827, 0.627, 0.290, 1.0);
uniform vec2 size = vec2(160.0, 214.0);
uniform float radius : hint_range(0.0, 24.0) = 4.0;
uniform float stripe_w : hint_range(0.0, 16.0) = 3.0;
uniform float stripe_inset : hint_range(0.0, 24.0) = 9.0;
uniform float ruled : hint_range(0.0, 48.0) = 24.0;
uniform float rule_alpha : hint_range(0.0, 0.2) = 0.035;
uniform float dead : hint_range(0.0, 1.0) = 0.0;
uniform float glow_amt : hint_range(0.0, 1.0) = 0.0;
uniform float stripe_glow : hint_range(0.0, 1.0) = 0.0;
uniform float hair : hint_range(0.0, 1.0) = 1.0;
uniform float tape : hint_range(0.0, 1.0) = 0.0;
uniform float pad : hint_range(0.0, 32.0) = 12.0;

float sd_round_box(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + vec2(r);
	return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

void fragment() {
	vec2 px = UV * size;
	vec2 center = size * 0.5;
	vec2 half_p = max(center - vec2(pad), vec2(1.0));
	float rad = min(radius, min(half_p.x, half_p.y) - 0.5);
	// CSS 3–4px radius: SDF on the pixel edge, ~1px AA.
	float sdf = sd_round_box(px - center, half_p, rad);
	float mask = 1.0 - smoothstep(-0.55, 0.55, sdf);
	// Card-edge ring for boards and drop targets. Idle hand cards leave this at 0.
	// HTML edgeGlow lives on the stripe (::before), not around the whole slip.
	float halo = 1.0 - smoothstep(0.0, 12.0, max(sdf, 0.0));
	float ring = 1.0 - smoothstep(0.0, 1.15, abs(sdf));
	float card_glow = glow_amt * (halo * 0.16 + ring * 0.72);

	vec2 local = px - vec2(pad);
	vec2 psz = max(size - vec2(pad * 2.0), vec2(1.0));
	float gy = clamp((local.y / psz.y) * 1.04 + (local.x / psz.x) * 0.07, 0.0, 1.0);
	vec3 col = mix(paper.rgb, paper2.rgb, smoothstep(0.0, 0.76, gy));
	col = mix(col, paper3.rgb, smoothstep(0.76, 1.0, gy));
	// Inset highlight — HTML `box-shadow: 0 1px 0 rgba(255,255,255,.72) inset`.
	if (local.y < 1.7 && sdf < -1.2) {
		col = mix(col, vec3(1.0), 0.72);
	}
	if (ruled > 1.0) {
		float line = abs(fract((local.y + 0.5) / ruled) - 0.5 / ruled);
		float rule = 1.0 - smoothstep(0.0, 0.65, line * ruled);
		col = mix(col, ink.rgb, rule * rule_alpha);
	}
	float sm = 0.0;
	float ss = 99.0;
	if (stripe_w > 0.15) {
		// HTML .card::before: left 0, top/bottom inset, width 3, radius 1.
		vec2 sp = px - vec2(pad + stripe_w * 0.5, center.y);
		float half_h = max(half_p.y - stripe_inset, 1.0);
		ss = sd_round_box(sp, vec2(stripe_w * 0.5, half_h), 1.0);
		sm = 1.0 - smoothstep(-0.5, 0.5, ss);
		col = mix(col, stripe.rgb, sm);
	}
	// edgeGlow: 1px brass ring (.22→.75) and a 12px blur (.35 at the peak) on the stripe.
	float s_halo = 1.0 - smoothstep(0.0, 12.0, max(ss, 0.0));
	float s_ring = 1.0 - smoothstep(0.0, 1.15, abs(ss));
	float around = stripe_glow * (s_halo * 0.35 + s_ring * 0.75) * (1.0 - sm);
	col = mix(col, glow.rgb, around * mask);
	if (dead > 0.0) {
		float g = dot(col, vec3(0.299, 0.587, 0.114));
		col = mix(col, vec3(g) * vec3(0.86, 0.82, 0.74), dead);
	}
	// 1px CSS hairline `border: 1px solid rgba(34,29,22,.22)`.
	float hair_m = 1.0 - smoothstep(0.0, 1.05, abs(sdf));
	col = mix(col, ink.rgb, hair_m * hair * 0.22);

	float tape_m = 0.0;
	if (tape > 0.5) {
		// HTML ::before tape: 86×18, top −9px, rotate −1.2deg.
		vec2 p = px - vec2(center.x, pad);
		float ang = -0.02094;
		vec2 r = vec2(p.x * cos(ang) - p.y * sin(ang), p.x * sin(ang) + p.y * cos(ang));
		vec2 d = abs(r) - vec2(43.0, 9.0);
		float td = min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
		tape_m = 1.0 - smoothstep(-0.5, 0.5, td);
		col = mix(col, vec3(0.851, 0.780, 0.620), tape_m);
		col = mix(col, vec3(0.784, 0.714, 0.553), tape_m * (1.0 - smoothstep(0.4, 1.2, abs(td))));
	}

	float alpha = max(mask, max(card_glow, max(around * (1.0 - mask), tape_m)));
	if (alpha <= 0.004) {
		discard;
	}
	vec3 out_col = mix(glow.rgb, col, mask);
	out_col = mix(out_col, col, tape_m);
	COLOR = vec4(out_col, alpha);
}
