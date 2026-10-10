import { test } from "vitest";
import assert from 'node:assert/strict';
import {OpenClawScopeClock} from '../../apps/gateway/src/adapters/openclaw-scope-clock.js';
test("UPGRADE.T08.719 fixed authority snapshot versus advancing actual wall", () => { let wall=1000,mono=0;const c=new OpenClawScopeClock(100000,()=>wall,()=>mono);c.startLease(90000);wall=1005;mono=5;assert.equal(c.observe(1000),1005);assert.throws(()=>c.startLease(90000),/cannot reset/); });
test("UPGRADE.T08.720 actual wall rollback permanently retires", () => { let wall=1000,mono=0;const c=new OpenClawScopeClock(100000,()=>wall,()=>mono);c.startLease(90000);wall=999;mono=1;assert.throws(()=>c.observe(),/regressed/);wall=1002;assert.throws(()=>c.observe(),/retired/); });
test("UPGRADE.T08.721 monotonic lease expiry with frozen wall", () => { let wall=1000,mono=0;const c=new OpenClawScopeClock(200000,()=>wall,()=>mono);c.startLease(90000);mono=90000;assert.throws(()=>c.observe(1000),/expired/);wall=999;assert.throws(()=>c.observe(),/retired/); });
test("UPGRADE.T08.722 monotonic quote deadline cannot be prolonged", () => { const wall=1000;let mono=0;const c=new OpenClawScopeClock(1500,()=>wall,()=>mono);c.startLease(90000);mono=500;assert.throws(()=>c.observe(),/expired/); });
test("UPGRADE.T08.723 observed quote expiry cannot revive", () => { let wall=1000;const mono=0;const c=new OpenClawScopeClock(1500,()=>wall,()=>mono);c.startLease(90000);assert.throws(()=>c.observe(1500),/expired/);wall=1001;assert.throws(()=>c.observe(1000),/retired/); });
test("UPGRADE.T08.724 monotonic regression retires", () => { const wall=1000;let mono=1;const c=new OpenClawScopeClock(100000,()=>wall,()=>mono);c.startLease(90000);mono=0;assert.throws(()=>c.observe(),/regressed/); });
