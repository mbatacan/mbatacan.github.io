// scene.ts touches the DOM/WebGL, so only its pure helpers are unit-tested here; the rest is
// verified visually (see the PR description).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BLADE_CENTER_OFFSET_M,
  dashSpans,
  elbowPosition,
  forwardStrokePose,
  gripPoints,
  paddlePose,
  shoulderPosition,
} from '../scene';

describe('forwardStrokePose', () => {
  it('keeps the blade in the water through the drive', () => {
    expect(forwardStrokePose(0).lift).toBe(0);
    expect(forwardStrokePose(0.2).lift).toBe(0);
    expect(forwardStrokePose(0.39).lift).toBe(0);
  });

  it('lifts the blade clear during recovery, peaking mid-recovery', () => {
    const early = forwardStrokePose(0.45).lift;
    const mid = forwardStrokePose(0.7).lift;
    const late = forwardStrokePose(0.95).lift;
    expect(early).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(early);
    expect(mid).toBeGreaterThan(late);
  });

  it('pulls for less of the cycle than it recovers', () => {
    // Drive is sweep going -1 -> +1; find where recovery (lift > 0) starts.
    const firstLifted = [...Array(100).keys()].find((i) => forwardStrokePose(i / 100).lift > 0);
    expect(firstLifted).toBeLessThan(50);
  });

  it('sweeps from the catch (-1) to the exit (+1) during the drive', () => {
    expect(forwardStrokePose(0).sweep).toBeCloseTo(-1);
    expect(forwardStrokePose(0.4).sweep).toBeCloseTo(1);
  });

  it('is continuous across the phase 1 -> 0 wrap', () => {
    const justBefore = forwardStrokePose(0.999);
    const wrapped = forwardStrokePose(1);
    expect(wrapped.sweep).toBeCloseTo(forwardStrokePose(0).sweep, 1);
    expect(justBefore.lift).toBeCloseTo(wrapped.lift, 1);
  });
});

/** Where the blade's center is, in the figure frame, for a pose. */
function bladeCenter(pose: ReturnType<typeof paddlePose>): THREE.Vector3 {
  return new THREE.Vector3(0, BLADE_CENTER_OFFSET_M, 0).applyEuler(pose.rotation).add(pose.position);
}

describe('paddlePose', () => {
  const catchPose = paddlePose(1, -1, 0);
  const exitPose = paddlePose(1, 1, 0);

  it('reaches forward at the catch and finishes behind the paddler at the exit', () => {
    expect(bladeCenter(catchPose).x).toBeGreaterThan(0.8);
    expect(bladeCenter(exitPose).x).toBeLessThan(-0.4);
  });

  it('leans the torso forward into the catch and upright at the exit', () => {
    expect(catchPose.torsoPitch).toBeGreaterThan(0.3);
    expect(exitPose.torsoPitch).toBeLessThan(0.05);
  });

  it('keeps the blade at a constant depth throughout the drive', () => {
    const depths = [-1, -0.5, 0, 0.5, 1].map((sweep) => bladeCenter(paddlePose(0, sweep, 0)).y);
    expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(1e-6);
  });

  it('lifts the blade well clear of the water at full lift', () => {
    const planted = bladeCenter(paddlePose(0, 0, 0)).y;
    const lifted = bladeCenter(paddlePose(0, 0, 1)).y;
    expect(lifted - planted).toBeGreaterThan(0.3);
  });

  it('puts the blade outboard of the top hand on both sides', () => {
    const topOf = (pose: ReturnType<typeof paddlePose>) =>
      new THREE.Vector3(0, 0.7, 0).applyEuler(pose.rotation).add(pose.position);
    const port = paddlePose(0, 0, 0);
    const starboard = paddlePose(1, 0, 0);
    expect(bladeCenter(port).z).toBeLessThan(topOf(port).z);
    expect(bladeCenter(port).z).toBeLessThan(0);
    expect(bladeCenter(starboard).z).toBeGreaterThan(topOf(starboard).z);
    expect(bladeCenter(starboard).z).toBeGreaterThan(0);
  });

  it('keeps the top of the shaft on the hand, which rides forward with the lean', () => {
    const handX = (pose: ReturnType<typeof paddlePose>) =>
      new THREE.Vector3(0, 0.7, 0).applyEuler(pose.rotation).add(pose.position).x;
    expect(handX(catchPose)).toBeGreaterThan(handX(exitPose));
  });
});

const ARM_REACH_M = 0.68; // upper arm + forearm

describe('arms', () => {
  it('keeps both hands within reach of their shoulders through a whole forward stroke, on both sides', () => {
    for (const side of [0, 1]) {
      for (let phase = 0; phase < 1; phase += 0.05) {
        const { sweep, lift } = forwardStrokePose(phase);
        const pose = paddlePose(side, sweep, lift);
        const { top, lower } = gripPoints(pose.position, pose.rotation);
        // The far arm holds the top hand, the paddling-side arm the lower hand (port is -z).
        const topShoulder = shoulderPosition(side === 0 ? 1 : -1, pose.torsoPitch);
        const lowerShoulder = shoulderPosition(side === 0 ? -1 : 1, pose.torsoPitch);
        expect(top.distanceTo(topShoulder)).toBeLessThan(ARM_REACH_M);
        expect(lower.distanceTo(lowerShoulder)).toBeLessThan(ARM_REACH_M);
      }
    }
  });

  it('keeps both hands within reach for the draw/poke/rudder paddle placement', () => {
    for (const sign of [-1, 1]) {
      for (const swing of [0, 0.5, 1]) {
        const position = new THREE.Vector3(0, 0.3, sign * (0.3 + 0.15 * swing));
        const rotation = new THREE.Euler(-sign * 0.19, 0, -0.3 + 0.5 * swing);
        const { top, lower } = gripPoints(position, rotation);
        expect(top.distanceTo(shoulderPosition(-sign, 0))).toBeLessThan(ARM_REACH_M);
        expect(lower.distanceTo(shoulderPosition(sign, 0))).toBeLessThan(ARM_REACH_M);
      }
    }
  });

  it('places the elbow so both arm segments keep their length', () => {
    const shoulder = shoulderPosition(1, 0.2);
    const hand = shoulder.clone().add(new THREE.Vector3(0.3, -0.25, 0.1));
    const elbow = elbowPosition(shoulder, hand, new THREE.Vector3(-0.3, -1, 0.6));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.34, 6);
    expect(elbow.distanceTo(hand)).toBeCloseTo(0.34, 6);
  });
});

describe('dashSpans', () => {
  it('ends the first dash exactly at the end of the line and steps back by dash + gap', () => {
    expect(dashSpans(20, 3, 2, 100)).toEqual([[17, 20], [12, 15], [7, 10], [2, 5]]);
  });

  it('cuts the dash that would pass the start of the line short', () => {
    expect(dashSpans(12, 3, 2, 100)).toEqual([[9, 12], [4, 7], [0, 2]]);
  });

  it('returns nothing for an empty line, and respects the dash cap', () => {
    expect(dashSpans(0, 3, 2, 100)).toEqual([]);
    expect(dashSpans(1000, 3, 2, 4)).toHaveLength(4);
  });

  it('keeps the dashes fixed relative to the far end as the near end moves in', () => {
    // Distances back from the end: the same pattern whatever the line's current length.
    const fromEnd = (length: number) =>
      dashSpans(length, 3, 2, 100)
        .filter(([from]) => from > 0)
        .map(([from, to]) => [length - to, length - from]);
    const longer = fromEnd(40);
    const shorter = fromEnd(37.3);
    shorter.forEach((span, i) => expect(span).toEqual(longer[i]));
  });
});
