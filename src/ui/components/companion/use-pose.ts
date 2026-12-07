// The pose on screen, following the act. The deciding is pose.ts's; what is
// here is the timer, because a pose held through a gap ends on a clock.

import { useEffect, useRef, useState } from "react";

import type { CompanionAct } from "./companion-motion";
import { NO_POSE, holdPose, poseEndsAt, type Pose, type PoseHold, type WorkKind } from "./pose";

export function usePose(act: CompanionAct, work: WorkKind, narrating = false): Pose | null {
  const holdRef = useRef<PoseHold>(NO_POSE);
  holdRef.current = holdPose(holdRef.current, act, work, Date.now(), narrating);
  const [, expire] = useState(0);
  const pose = holdRef.current.pose;
  const endsAt = poseEndsAt(holdRef.current, act, work, narrating);

  useEffect(() => {
    if (endsAt === null) return;
    const timer = setTimeout(() => expire((n) => n + 1), Math.max(0, endsAt - Date.now()));
    return () => clearTimeout(timer);
  }, [endsAt]);

  return pose;
}
