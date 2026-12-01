import * as THREE from 'three';
import { Ball } from '../elements/ball.js';
import { Domino } from '../elements/domino.js';
import { Pivot } from '../elements/pivot.js';

export class MultilevelDemo {
  static ID = 'multilevel';
  static DESCRIPTION = '500 dominoes / four offset levels with spinner-fed chutes';
  static DOMINO_COUNT = 500;
  static SPACING = 0.19;
  static CONSTANTS = Object.freeze({
    levelCount: 4,
    levelHeight: 2.2,
    rampRun: 3.8,
    rampCatchGap: 0.2,
    secondRampRun: 4,
    secondRampCatchGap: 0.2,
    rampLandingGap: 0.05,
    rampLandingHeight: 0.45,
    rampFriction: 0.005,
    rampRailHeight: 0.3,
    rampRailThickness: 0.12,
    trackEdgeHeight: 0.12,
    trackEdgeThickness: 0.08,
    trackWallHeight: 1.2,
    trackWallThickness: 0.08,
    trackZOffset: 0.22,
    starterInset: 0.25,
    transferBallSpinnerOffset: 0.4,
    transferBallHeight: 0.43,
    transferSpinnerHeight: 0.55,
    transferHoleLength: 1,
    transferHoleWidth: 0.75,
    transferBallLaneOffset: 0.25,
    floorDepth: 4.8
  });

  create() {
    const config = MultilevelDemo.CONSTANTS;
    const dominoSize = Domino.DEFAULTS.size;
    const dominoesPerLevel = MultilevelDemo.DOMINO_COUNT / config.levelCount;
    if (!Number.isInteger(config.levelCount)
      || config.levelCount < 1
      || !Number.isInteger(MultilevelDemo.DOMINO_COUNT)
      || MultilevelDemo.DOMINO_COUNT < 1
      || !Number.isInteger(dominoesPerLevel)) {
      throw new RangeError(
        'Multilevel demo requires a positive integer domino count divisible by its level count.'
      );
    }
    const trackLength = (dominoesPerLevel - 1) * MultilevelDemo.SPACING;
    const halfTrackLength = trackLength / 2;
    const topLevelY = (config.levelCount - 1) * config.levelHeight;
    const firstTrackStartX = -halfTrackLength + config.starterInset;
    const tracks = [{
      y: topLevelY,
      direction: 1,
      startX: firstTrackStartX,
      z: -config.trackZOffset
    }];
    const transitions = [];
    const dominoes = [];
    const surfaces = [];
    const pivots = [];
    const balls = [];
    let groundBounds = null;

    for (let levelIndex = 0; levelIndex < config.levelCount - 1; levelIndex += 1) {
      const track = tracks[levelIndex];
      const rampRun = levelIndex === 1 ? config.secondRampRun : config.rampRun;
      const catchGap = levelIndex === 1
        ? config.secondRampCatchGap
        : config.rampCatchGap;
      const trackEndX = track.startX + track.direction * trackLength;
      const startX = trackEndX + track.direction * catchGap;
      const endX = startX - track.direction * rampRun;
      const holeCenterX = startX - track.direction * config.transferHoleLength / 2;
      const holeZ = -track.z - Math.sign(track.z) * config.transferBallLaneOffset;
      tracks.push({
        y: topLevelY - config.levelHeight * (levelIndex + 1),
        direction: -track.direction,
        startX: endX - track.direction * config.rampLandingGap,
        z: -track.z
      });
      transitions.push({
        track,
        nextTrack: tracks[levelIndex + 1],
        trackEndX,
        startX,
        endX,
        holeCenterX,
        holeZ
      });
    }

    for (let levelIndex = 0; levelIndex < tracks.length; levelIndex += 1) {
      const track = tracks[levelIndex];
      const endX = track.startX + track.direction * trackLength;
      const rotation = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        track.direction === 1 ? 0 : Math.PI
      );

      for (let indexInLevel = 0; indexInLevel < dominoesPerLevel; indexInLevel += 1) {
        dominoes.push(new Domino({
          position: new THREE.Vector3(
            track.startX + track.direction * indexInLevel * MultilevelDemo.SPACING,
            track.y + dominoSize.y / 2,
            track.z
          ),
          rotation
        }));
      }

      const baseStartMargin = levelIndex === 0
        ? 0.06 + config.starterInset
        : 0.06;
      const incomingTransition = levelIndex > 0 ? transitions[levelIndex - 1] : null;
      const startMargin = incomingTransition
        ? Math.max(
          baseStartMargin,
          Math.abs(incomingTransition.startX - track.startX) + 0.1
        )
        : baseStartMargin;
      const transition = levelIndex < transitions.length
        ? transitions[levelIndex]
        : null;
      const endMargin = transition
        ? Math.max(Math.abs(transition.startX - endX) + 0.05, 0.8)
        : 0.06;
      const platformMinX = Math.min(
        track.startX - track.direction * startMargin,
        endX + track.direction * endMargin
      );
      const platformMaxX = Math.max(
        track.startX - track.direction * startMargin,
        endX + track.direction * endMargin
      );
      const platformMinZ = track.z - config.floorDepth / 2;
      const platformMaxZ = track.z + config.floorDepth / 2;
      const addPlatformSection = (minX, maxX, minZ, maxZ) => {
        if (maxX <= minX || maxZ <= minZ) return;
        surfaces.push({
          position: new THREE.Vector3(
            (minX + maxX) / 2,
            track.y - 0.09,
            (minZ + maxZ) / 2
          ),
          size: { x: maxX - minX, y: 0.18, z: maxZ - minZ },
          rotation: new THREE.Quaternion(),
          friction: 0.8
        });
      };

      if (levelIndex === tracks.length - 1) {
        groundBounds = { minX: platformMinX, maxX: platformMaxX };
      } else if (transition) {
        const holeMinX = transition.holeCenterX - config.transferHoleLength / 2;
        const holeMaxX = transition.holeCenterX + config.transferHoleLength / 2;
        const holeMinZ = transition.holeZ - config.transferHoleWidth / 2;
        const holeMaxZ = transition.holeZ + config.transferHoleWidth / 2;
        addPlatformSection(platformMinX, holeMinX, platformMinZ, platformMaxZ);
        addPlatformSection(holeMaxX, platformMaxX, platformMinZ, platformMaxZ);
        addPlatformSection(holeMinX, holeMaxX, platformMinZ, holeMinZ);
        addPlatformSection(holeMinX, holeMaxX, holeMaxZ, platformMaxZ);
      } else {
        addPlatformSection(platformMinX, platformMaxX, platformMinZ, platformMaxZ);
      }

      if (levelIndex > 0) {
        const hasTransfer = levelIndex < tracks.length - 1;
        const incoming = transitions[levelIndex - 1];
        const trackGuardStartX = track.startX - track.direction * 0.1;
        const extendedGuardStartX = incoming.startX - track.direction * 0.1;
        const rearCurbX = extendedGuardStartX + track.direction * 0.05;
        const guardEndX = hasTransfer
          ? endX - track.direction * 0.8
          : endX + track.direction * 0.1;
        const guardMinX = Math.min(trackGuardStartX, guardEndX);
        const guardMaxX = Math.max(trackGuardStartX, guardEndX);
        const guardLength = guardMaxX - guardMinX;
        const guardCenterX = (guardMinX + guardMaxX) / 2;
        const edgeOffset = dominoSize.z / 2
          + config.trackEdgeThickness / 2
          + 0.025;
        const chuteSide = -Math.sign(track.z);

        for (const side of [-1, 1]) {
          const isChuteSide = side === chuteSide;
          const height = isChuteSide
            ? config.trackWallHeight
            : config.trackEdgeHeight;
          const thickness = isChuteSide
            ? config.trackWallThickness
            : config.trackEdgeThickness;
          const offset = isChuteSide
            ? edgeOffset
              + config.trackEdgeThickness / 2
              + config.trackWallThickness / 2
              + 0.025
            : edgeOffset;
          surfaces.push({
            position: new THREE.Vector3(
              guardCenterX,
              track.y + height / 2,
              track.z + side * offset
            ),
            size: { x: guardLength, y: height, z: thickness },
            rotation: new THREE.Quaternion(),
            friction: 0.8
          });
        }

        surfaces.push({
          position: new THREE.Vector3(
            rearCurbX,
            track.y + config.trackEdgeHeight / 2,
            track.z
          ),
          size: {
            x: config.trackEdgeThickness,
            y: config.trackEdgeHeight,
            z: config.floorDepth
          },
          rotation: new THREE.Quaternion(),
          friction: 0.8
        });
      }
    }

    for (const transition of transitions) {
      const {
        track,
        nextTrack,
        trackEndX,
        startX,
        endX,
        holeZ
      } = transition;
      const startY = track.y - 0.02;
      const endY = nextTrack.y + config.rampLandingHeight;
      const startPoint = new THREE.Vector3(startX, startY, holeZ);
      const endPoint = new THREE.Vector3(endX, endY, nextTrack.z);
      const rampAxisX = endPoint.clone().sub(startPoint).normalize();
      const rampAxisZ = new THREE.Vector3(-rampAxisX.z, 0, rampAxisX.x).normalize();
      const rampAxisY = rampAxisZ.clone().cross(rampAxisX).normalize();
      const rampRotation = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(rampAxisX, rampAxisY, rampAxisZ)
      );
      const rampLength = startPoint.distanceTo(endPoint);
      const rampThickness = 0.12;
      const centerline = startPoint.clone().add(endPoint).multiplyScalar(0.5);
      const rampPosition = centerline.clone().addScaledVector(rampAxisY, -rampThickness / 2);

      surfaces.push({
        position: rampPosition,
        size: { x: rampLength, y: rampThickness, z: dominoSize.z },
        rotation: rampRotation,
        friction: config.rampFriction,
        isRamp: true
      });

      const railOffset = dominoSize.z / 2 + config.rampRailThickness / 2;
      for (const offset of [-railOffset, railOffset]) {
        const railPosition = centerline.clone()
          .addScaledVector(rampAxisY, config.rampRailHeight / 2)
          .addScaledVector(rampAxisZ, offset);
        surfaces.push({
          position: railPosition,
          size: {
            x: rampLength,
            y: config.rampRailHeight,
            z: config.rampRailThickness
          },
          rotation: rampRotation.clone(),
          friction: 0.1,
          isRamp: true
        });
      }

      const signPosition = new THREE.Vector3(
        trackEndX + track.direction * 0.15,
        track.y + config.transferSpinnerHeight,
        0
      );
      const ballPosition = new THREE.Vector3(
        signPosition.x - track.direction * config.transferBallSpinnerOffset,
        track.y + config.transferBallHeight,
        holeZ
      );
      surfaces.push({
        position: new THREE.Vector3(
          ballPosition.x,
          ballPosition.y - Ball.DEFAULTS.radius - 0.04,
          ballPosition.z
        ),
        size: { x: 0.24, y: 0.08, z: 0.36 },
        rotation: new THREE.Quaternion(),
        friction: 0.1
      });
      const anchor = signPosition.clone();
      pivots.push(new Pivot({
        anchor,
        pose: { position: signPosition, rotation: new THREE.Quaternion() },
        postPose: {
          position: new THREE.Vector3(
            signPosition.x,
            track.y + dominoSize.y / 2,
            signPosition.z
          )
        }
      }));
      balls.push(new Ball({
        position: ballPosition,
        rotation: new THREE.Quaternion()
      }));
    }

    return {
      dominoes,
      surfaces,
      pivots,
      balls,
      starters: [dominoes[0]],
      ground: {
        width: groundBounds.maxX - groundBounds.minX,
        depth: config.floorDepth,
        thickness: 0.18,
        centerX: (groundBounds.minX + groundBounds.maxX) / 2,
        friction: 0.8
      },
      camera: {
        position: { x: 0, y: 20, z: 60 },
        target: {
          x: 0,
          y: config.levelHeight * (config.levelCount - 1) / 2,
          z: 0
        }
      }
    };
  }
}
