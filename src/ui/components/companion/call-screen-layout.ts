// The expanded stage is immediately before the avatar in LumenTop. Resize its
// existing hit area and fade only the figure, leaving the name pill legible.
const HEAD = [
	"[&+div:has([data-lumen=head])]:top-(--call-head-top)!",
	"[&+div>div>div:has(>[data-lumen=head])]:size-(--call-head-size)!",
	"[&+div_[data-companion]]:[mask-image:linear-gradient(black_76%,transparent_99%)]",
];
const HALF = [
	"[&,&+div]:[--call-hero-height:46dvh]",
	"[&+div]:[--call-head-size:min(115vw,calc(50dvh_-_env(safe-area-inset-top)))]",
	"[&+div]:[--call-head-top:max(calc(env(safe-area-inset-top)_-_20px),calc(var(--call-hero-height)_-_var(--call-head-size)))]",
	"[&+div>div:has(>[role=status])]:absolute",
	"[&+div>div:has(>[role=status])]:top-[calc(var(--call-hero-height)_-_var(--call-head-top)_-_2rem)]",
];
const FULL = [
	"[&+div]:[--call-head-top:calc(env(safe-area-inset-top)_+_1dvh)]",
	"[&+div>div:has(>[role=status])]:absolute",
	"[&+div>div:has(>[role=status])]:top-[calc(var(--call-head-size)*0.9_-_0.5rem)]",
];
// Leave room for the transcript and composer on a short phone in landscape.
const FULL_PHONE = "[&+div]:[--call-head-size:min(135vw,60dvh,max(26dvh,calc(100dvh_-_13.5rem)))]";
const FULL_WIDE = "[&+div]:[--call-head-size:min(76vw,72dvh)]";

export function expandedHeadLayout(stage: "half" | "full", phone: boolean) {
	return [HEAD, stage === "half" ? HALF : [FULL, phone ? FULL_PHONE : FULL_WIDE]];
}
