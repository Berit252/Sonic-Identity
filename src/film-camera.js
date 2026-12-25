import * as THREE from 'three';
import { pitch, yaw, filmCenter, followPitch, followYaw, followCenter } from './framing.js';

const filmAngle = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'ZXY'));
const followAngle = new THREE.Quaternion().setFromEuler(new THREE.Euler(followPitch, followYaw, 0, 'ZXY'));
export const studioDepth = 37;

// Reproduce the film's perspective about the box centre and then relax it
// into the existing orthographic view. Stage.update rebuilds the normal
// projection at the start of every frame. No geometry or texture is warped.
export function matchCamera(camera, length, amount, follow = false) {
  const projection = camera.projectionMatrix;
  const k = amount / ((follow ? followCenter : filmCenter).distance * length);
  projection.elements[11] = -k;
  projection.elements[15] = 1 - studioDepth * k;
  camera.projectionMatrixInverse.copy(projection).invert();
}

export function previewPose(camera, length, bob, angle, amount, position, rotation, follow = false, offset = 0) {
  const center = follow ? followCenter : filmCenter;
  const px = length * center.x * amount + (1 - amount) * offset * camera.right / camera.zoom;
  const py = length * center.y * amount + (1 - amount) * bob * camera.top / camera.zoom;
  position.set(px, py, -studioDepth).applyMatrix4(camera.matrixWorld);
  rotation.copy(angle).slerp(follow ? followAngle : filmAngle, amount).premultiply(camera.quaternion);
}
