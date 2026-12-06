// IDM 跟驰模型与 MOBIL 换道安全条件。

import { clamp } from './math.js';

export function idmAcceleration(v, v0, gap, dv, p) {
  const aMax = p.aMax;
  const b = p.b;
  const T = p.headway;
  const s0 = p.minGap;
  const delta = p.delta ?? 4;
  const free = 1 - Math.pow(clamp(v / Math.max(0.1, v0), 0, 3), delta);
  const sStar = s0 + Math.max(0, v * T + (v * dv) / (2 * Math.sqrt(aMax * b)));
  const interaction = gap > 0 ? Math.pow(sStar / gap, 2) : 12;
  return clamp(aMax * (free - interaction), -9, aMax);
}

export function laneChangeSafe(veh, target, targetLeader, targetFollower, p) {
  const leadGap = targetLeader ? targetLeader.s - veh.s - veh.length : 999;
  const followGap = targetFollower ? veh.s - targetFollower.s - veh.length : 999;
  const minLead = Math.max(9, veh.v * 0.85 + 4);
  const minFollow = Math.max(8, (targetFollower?.v ?? 0) * 0.8 + 4);
  if (leadGap < minLead || followGap < minFollow) return false;
  const aTarget = idmAcceleration(
    veh.v,
    target.speedLimit,
    targetLeader ? leadGap : 999,
    targetLeader ? veh.v - targetLeader.v : 0,
    p,
  );
  const aCurrent = idmAcceleration(
    veh.v,
    veh.laneSpeedLimit,
    veh.leaderGap ?? 999,
    veh.leaderDv ?? 0,
    p,
  );
  const followerPenalty = targetFollower
    ? Math.max(0, -idmAcceleration(targetFollower.v, target.speedLimit, followGap, targetFollower.v - veh.v, p))
    : 0;
  return aTarget + p.politeness * followerPenalty > aCurrent - p.laneChangeThreshold;
}
