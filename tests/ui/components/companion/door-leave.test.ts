import { describe, expect, test } from "bun:test";

import { leaveDoor, registerDoorCloser } from "../../../../src/ui/components/companion/door-leave";

describe("door-leave", () => {
	test("a sidebar row closes the open door through Lumen's registered close", () => {
		let closed = 0;
		const unregister = registerDoorCloser(() => closed++);
		leaveDoor();
		expect(closed).toBe(1);
		unregister();
		leaveDoor();
		expect(closed).toBe(1);
	});

	test("an older registration's cleanup leaves the newer one in place", () => {
		const calls: string[] = [];
		const first = registerDoorCloser(() => calls.push("first"));
		const second = registerDoorCloser(() => calls.push("second"));
		first();
		leaveDoor();
		expect(calls).toEqual(["second"]);
		second();
	});
});
