// The pack page's one script. Opened plainly it is the comparison view; opened
// by that view as ?pack-frame=1 it is one side of the pack running the app.

import { bootCompare } from "./compare";
import type { PackConfig } from "./config";
import { bootFrame } from "./frame";

const config = JSON.parse(document.getElementById("pack-config")?.textContent ?? "{}") as PackConfig;
const params = new URLSearchParams(location.search);
if (params.get("pack-frame") === "1") void bootFrame(params, config);
else bootCompare(config);
