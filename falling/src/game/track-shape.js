import * as THREE from 'three';
import { inArena } from './arena-layout.js';

export const TRACK_TYPES = Object.freeze(['track', 'curveLeft', 'curveRight', 'emitter']);
export const MAX_TRACK_TURN = Math.PI / 4;
const UP = new THREE.Vector3(0, 1, 0);
const SPACING = 0.22;
export const MAX_TRACK_DRAFT = 44;

export function trackPoints(type, turn = type === 'curveLeft' ? MAX_TRACK_TURN : type === 'curveRight' ? -MAX_TRACK_TURN : 0) {
  const points = [{ position: new THREE.Vector3(), angle: -turn / 2 }];
  for (let index = 1; index < 4; index += 1) {
    const angle = -turn / 2 + turn * index / 3;
    const direction = new THREE.Vector3(0, 0, -1).applyAxisAngle(
      UP, (points[index - 1].angle + angle) / 2
    );
    points.push({ position: points[index - 1].position.clone().addScaledVector(direction, SPACING), angle });
  }
  const midpoint = points[0].position.clone().add(points[3].position).multiplyScalar(0.5);
  for (const point of points) point.position.sub(midpoint);
  return points;
}

export function hasEmitter(item) {
  return item.emits ?? (item.type === 'emitter');
}

export function trackWorldPoints(item) {
  const yaw = item.angle ?? 0;
  return trackPoints(item.type, item.turn).map(({ position, angle }) => ({
    position: position.applyAxisAngle(UP, yaw).add(new THREE.Vector3(item.x, 0, item.z)),
    angle: yaw + angle
  }));
}

export function trackFitsCourse(points, battlefield) {
  return points.every(({ position }) => inArena(position.x, position.z, battlefield, 0.48));
}

function nextEntry(points) {
  const end = points.at(-1);
  return end.position.clone().addScaledVector(new THREE.Vector3(-Math.sin(end.angle), 0, -Math.cos(end.angle)), SPACING);
}

function trackLinks(items) {
  const points = items.map(trackWorldPoints);
  const entries = points.map((track) => track[0].position);
  return points.map((track, index) => {
    const exit = nextEntry(track);
    return entries.findIndex((entry, other) => index !== other && exit.distanceToSquared(entry) < 0.018);
  });
}

export function trackEnds(items) {
  const links = trackLinks(items);
  return items.filter((_, index) => links[index] < 0);
}

export function trackSuffix(items, segment) {
  const links = trackLinks(items);
  const removed = new Set();
  for (let index = items.indexOf(segment); index >= 0 && !removed.has(items[index]); index = links[index]) {
    removed.add(items[index]);
  }
  return [...removed];
}

export function trackStarts(items) {
  const links = trackLinks(items);
  const successors = new Set(links);
  const reached = new Set();
  const starts = [];
  const follow = (start) => {
    starts.push(items[start]);
    for (let index = start; index >= 0 && !reached.has(index); index = links[index]) {
      reached.add(index);
    }
  };
  for (const index of items.keys()) {
    if (!successors.has(index)) follow(index);
  }
  // Closed routes have no natural start. Use their first placed segment.
  for (const index of items.keys()) {
    if (!reached.has(index)) follow(index);
  }
  return starts;
}

export function draftTrack(start, tail, target, existing, battlefield, limit) {
  const draft = [];
  const occupied = existing.map(({ x, z }) => ({ x, z }));
  let points = tail && trackWorldPoints(tail);
  for (let index = 0; index < Math.min(limit, MAX_TRACK_DRAFT); index += 1) {
    const entry = points ? nextEntry(points) : start;
    if (entry.distanceTo(target) < 0.5) break;
    const desired = Math.atan2(entry.x - target.x, entry.z - target.z);
    const heading = points?.at(-1).angle ?? desired;
    const error = Math.atan2(Math.sin(desired - heading), Math.cos(desired - heading));
    const turn = THREE.MathUtils.clamp(error * 1.25, -MAX_TRACK_TURN, MAX_TRACK_TURN);
    const angle = heading + turn / 2;
    const offset = trackPoints('track', turn)[0].position.applyAxisAngle(UP, angle);
    const item = { type: 'track', x: entry.x - offset.x, z: entry.z - offset.z, angle, turn };
    points = trackWorldPoints(item);
    if (occupied.some(({ x, z }) => Math.hypot(x - item.x, z - item.z) < 0.63)
      || !trackFitsCourse(points, battlefield)) break;
    draft.push(item);
    occupied.push(item);
  }
  return draft;
}
