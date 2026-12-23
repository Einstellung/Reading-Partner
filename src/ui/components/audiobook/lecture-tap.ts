// Whether a press on the lecture is a press on the lecture itself, or on a
// control that sits in it. The phone's bars (phone/audiobook) and the closing
// of an open question on every form (AudiobookStage, PhoneAudiobookStage) both
// act only on the former.

// What a press on the lecture leaves to the thing it landed on.
const OWN_TAP = "button, a, input, textarea, select, label, form, [role='button'], [data-own-tap]";

export function isLectureTap(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return true;
  return (target as Element).closest(OWN_TAP) === null;
}
