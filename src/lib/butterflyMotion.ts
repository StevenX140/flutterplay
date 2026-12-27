import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ButterflyPhase } from '../types';

export interface MotionInput {
  dt: number;
  /** Half extents of the view at z = 0. */
  halfWidth: number;
  halfHeight: number;
  cameraZ: number;
  /** How far right it may wander, as a fraction of halfWidth. Keeps it off the guide. */
  rightLimit: number;
  /** Wingspan in world units. */
  size: number;
  /** Body centre to feet in world units. */
  foot: number;
  invited: boolean;
  /** Where the feet should come to rest. */
  perch: Vector3;
  /** How tightly to follow the finger (1/s). Lower when readings are sparse, so they blend. */
  follow: number;
  /** Reduced motion: slower, straighter, no flourishes. */
  calm: boolean;
}

const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Dorsal direction in flight: tipped towards the viewer so the wings read as wings. */
const FLIGHT_UP = new Vector3(0, 0.6, 0.8).normalize();
/** Dorsal direction at rest: more upright, still showing the open wings. */
const PERCH_UP = new Vector3(0, 0.86, 0.5).normalize();

/**
 * The butterfly's behaviour: a steering model in free flight that hands over to
 * a critically damped spring, relative to the fingertip, for landing. Velocity
 * is continuous across every hand-over, so nothing ever jumps.
 */
export class ButterflyMotion {
  phase: ButterflyPhase = 'flying';
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly quaternion = new Quaternion();
  /** Wing rate relative to ordinary flight. */
  effort = 1;
  /** 0 in the air, 1 when standing on the finger. */
  contact = 0;

  private time = 0;
  private inPhase = 0;
  private started = false;
  private readonly waypoint = new Vector3();
  private waypointAge = 0;
  private hover = 0;
  private readonly anchor = new Vector3();
  private readonly offset = new Vector3();
  private readonly offsetVelocity = new Vector3();
  private readonly heading = new Vector3(-1, 0, 0.2);
  private side = 1;
  private nextFidget = 3;
  private fidget = 0;

  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly goal = new Vector3();
  private readonly previous = new Vector3();
  private readonly basis = new Matrix4();
  private readonly target = new Quaternion();

  constructor(private readonly random: () => number = Math.random) {}

  /** Send the butterfly back out of frame to make its entrance again. */
  restart() {
    this.started = false;
  }

  update(input: MotionInput) {
    const dt = clamp(input.dt, 1e-4, 0.05);
    if (!this.started) this.enter(input);
    this.time += dt;
    this.inPhase += dt;
    this.previous.copy(this.position);
    this.transition(input);

    switch (this.phase) {
      case 'flying':
        this.fly(input, dt);
        break;
      case 'noticing':
        this.notice(input, dt);
        break;
      case 'approaching':
        this.approach(input, dt);
        break;
      case 'landing':
      case 'perched':
        this.settle(input, dt);
        break;
      case 'takeoff':
        this.leave(input, dt);
        break;
    }
    this.orient(input, dt);
  }

  // ---- state changes -------------------------------------------------------

  private set(phase: ButterflyPhase) {
    this.phase = phase;
    this.inPhase = 0;
  }

  private enter(input: MotionInput) {
    this.started = true;
    this.position.set(-input.halfWidth - input.size, input.halfHeight * 0.45, -0.5);
    this.velocity.set(1, -0.1, 0);
    this.heading.set(1, 0, 0.2);
    this.contact = 0;
    this.hover = 0;
    this.waypoint.set(input.halfWidth * -0.1, input.halfHeight * 0.25, 0.4);
    this.waypointAge = 0;
    this.set('flying');
  }

  private transition(input: MotionInput) {
    const { invited, calm } = input;
    switch (this.phase) {
      case 'flying':
        if (invited) this.set(calm ? 'approaching' : 'noticing');
        break;
      case 'takeoff':
        if (this.inPhase > 1) {
          this.pickWaypoint(input);
          this.set('flying');
        }
        break;
      case 'noticing':
      case 'approaching':
        if (!invited) {
          this.pickWaypoint(input);
          this.set('flying');
        } else if (this.phase === 'noticing' && this.inPhase > 0.42) {
          this.set('approaching');
        } else if (this.phase === 'approaching' && this.position.distanceTo(this.hoverPoint(input)) < input.size * 0.34) {
          this.anchor.copy(this.restPoint(input));
          this.offset.copy(this.position).sub(this.anchor);
          this.offsetVelocity.copy(this.velocity);
          this.side = this.heading.x < 0 ? -1 : 1;
          this.set('landing');
        }
        break;
      case 'landing':
      case 'perched':
        if (!invited) {
          if (this.phase === 'landing' && this.contact < 0.5) {
            this.pickWaypoint(input);
            this.set('flying');
          } else {
            this.set('takeoff');
          }
        } else if (this.restPoint(input).distanceTo(this.anchor) > input.size * 1.1) {
          this.set('approaching'); // the hand jumped away; follow through the air
        } else if (this.phase === 'landing' && this.inPhase > 0.6 && this.offset.length() < input.size * 0.022) {
          this.offsetVelocity.y -= input.calm ? 0 : 0.42 * input.size; // the finger takes its weight
          this.nextFidget = 3 + this.random() * 3;
          this.set('perched');
        }
        break;
    }
  }

  // ---- behaviours ----------------------------------------------------------

  private pickWaypoint(input: MotionInput) {
    for (let i = 0; i < 8; i++) {
      const z = -2.4 + this.random() * 3.4;
      const spread = (input.cameraZ - z) / input.cameraZ;
      this.waypoint.set(
        (-0.74 + this.random() * (0.74 + input.rightLimit)) * input.halfWidth * spread,
        (-0.38 + this.random() * 1.0) * input.halfHeight * spread,
        z,
      );
      if (this.waypoint.distanceTo(this.position) > input.halfWidth * 0.45) break;
    }
    this.waypointAge = 0;
  }

  /** Steer velocity towards `desired` (held in this.a) and integrate. */
  private steer(rate: number, dt: number) {
    this.velocity.lerp(this.a, damp(rate, dt));
    this.position.addScaledVector(this.velocity, dt);
  }

  /** Slow, never-repeating air currents. */
  private drift(out: Vector3, amount: number) {
    const t = this.time;
    out.x += amount * (0.6 * Math.sin(t * 1.13 + 0.4) + 0.4 * Math.sin(t * 2.31 + 2.1));
    out.y += amount * (0.95 * Math.sin(t * 2.57) + 0.5 * Math.sin(t * 4.19 + 1.3));
    out.z += amount * 0.5 * Math.sin(t * 0.83 + 4.2);
  }

  private fly(input: MotionInput, dt: number) {
    const pace = clamp(input.halfWidth * 0.34, 0.75, 1.75) * (input.calm ? 0.45 : 1);
    this.waypointAge += dt;
    this.a.copy(this.waypoint).sub(this.position);
    const distance = this.a.length();
    if (this.hover > 0) {
      this.hover -= dt;
      this.a.multiplyScalar(0.35);
      if (this.hover <= 0) this.pickWaypoint(input);
    } else {
      // unhurried, breathing pace; slows as it arrives
      const breath = 0.82 + 0.28 * Math.sin(this.time * 0.61 + 1);
      this.a.setLength(pace * breath * clamp(distance / 1.1, 0.3, 1));
      if (distance < 0.5 || this.waypointAge > 9) {
        if (this.random() < 0.4) this.hover = 1.1 + this.random() * 1.7;
        else this.pickWaypoint(input);
      }
    }
    this.drift(this.a, pace * (input.calm ? 0.12 : 0.42));
    this.steer(1.7, dt);
    this.contact *= 1 - damp(6, dt);
    const lift = this.velocity.y / pace;
    const effort = this.hover > 0 ? 1.08 : clamp(0.92 + lift * 0.75, 0.42, 1.45);
    this.effort += (effort * (input.calm ? 0.55 : 1) - this.effort) * damp(3.5, dt);
  }

  /** Anticipation: a small lift backwards while it turns to look. */
  private notice(input: MotionInput, dt: number) {
    this.a.copy(this.position).sub(input.perch).setLength(0.45);
    this.a.y += 0.75;
    this.steer(5, dt);
    this.effort += (1.35 - this.effort) * damp(8, dt);
  }

  private approach(input: MotionInput, dt: number) {
    this.a.copy(this.hoverPoint(input)).sub(this.position);
    const distance = this.a.length();
    const top = (input.calm ? 1.6 : 3.3) * clamp(input.halfWidth / 4, 0.7, 1.15);
    this.a.setLength(Math.min(top, distance * 2.1 + 0.12));
    if (!input.calm) this.drift(this.a, 0.75 * clamp(distance / 2.5, 0, 1));
    // eases out of the pause instead of darting
    this.steer(1.2 + 3.2 * clamp(this.inPhase / 0.7, 0, 1), dt);
    this.contact *= 1 - damp(6, dt);
    this.effort += ((input.calm ? 0.6 : 1.2) - this.effort) * damp(4, dt);
  }

  private settle(input: MotionInput, dt: number) {
    const { size, calm } = input;
    // follow the finger tightly, but never faster than a body could be carried
    this.a.copy(this.restPoint(input)).sub(this.anchor).multiplyScalar(damp(input.follow, dt));
    this.anchor.add(this.a.clampLength(0, 18 * dt));

    this.goal.set(0, 0, 0);
    let omega = 13;
    if (this.phase === 'landing') {
      omega = calm ? 3 : 4.6;
      if (!calm && this.inPhase < 0.4) this.goal.set(0, size * 0.42, 0.12); // flare before touching down
    }
    // semi-implicit critically damped spring
    this.b.copy(this.goal).sub(this.offset).multiplyScalar(omega * omega);
    this.b.addScaledVector(this.offsetVelocity, -2 * omega);
    this.offsetVelocity.addScaledVector(this.b, dt);
    this.offset.addScaledVector(this.offsetVelocity, dt);

    this.position.copy(this.anchor).add(this.offset);
    if (this.phase === 'perched' && !calm) {
      const t = this.time, k = size * 0.004 * clamp(this.inPhase, 0, 1);
      this.position.x += k * Math.sin(t * 1.9);
      this.position.y += k * Math.sin(t * 2.7 + 1);
    }
    this.velocity.copy(this.position).sub(this.previous).divideScalar(dt).clampLength(0, 4);
    this.contact = this.phase === 'perched' ? this.contact + (1 - this.contact) * damp(9, dt) : clamp(1 - this.offset.length() / (size * 0.5), 0, 1);

    let effort = 1.15;
    if (this.phase === 'perched') {
      // slow open-and-close, with the odd resettling shuffle
      this.nextFidget -= dt;
      if (this.nextFidget < 0) {
        this.fidget = 0.45;
        this.nextFidget = 5 + this.random() * 5;
      }
      this.fidget = Math.max(0, this.fidget - dt);
      effort = this.fidget > 0 && !calm ? 0.55 : 0.115 + 0.05 * Math.sin(this.time * 0.7);
    } else if (this.inPhase > 0.4) {
      effort = 1.15 - 0.6 * this.contact;
    }
    this.effort += (effort - this.effort) * damp(this.phase === 'perched' ? 3.2 : 6, dt);
  }

  private leave(input: MotionInput, dt: number) {
    const crouch = input.calm ? 0 : 0.15;
    if (this.inPhase < crouch) {
      this.velocity.lerp(this.a.set(0, -0.45 * input.size, 0), damp(14, dt));
      this.position.addScaledVector(this.velocity, dt);
      this.effort += (0.5 - this.effort) * damp(10, dt);
      return;
    }
    const fade = 1 - clamp((this.inPhase - crouch) / 0.9, 0, 1);
    const away = this.position.x > input.halfWidth * Math.min(0.3, input.rightLimit - 0.2) ? -1 : this.position.x < -input.halfWidth * 0.3 ? 1 : this.side;
    const ceiling = clamp((input.halfHeight * 0.75 - this.position.y) / input.halfHeight, -0.2, 1);
    this.a.set(away * (0.5 + 0.7 * (1 - fade)), (0.5 + 2.1 * fade) * ceiling, 0.35 * fade).multiplyScalar(input.calm ? 0.5 : 1);
    this.steer(6, dt);
    this.contact *= 1 - damp(10, dt);
    this.effort += ((input.calm ? 0.7 : 1.7) - this.effort) * damp(12, dt);
  }

  // ---- geometry ------------------------------------------------------------

  /** Body position when the feet are on the finger. */
  private restPoint(input: MotionInput) {
    return this.c.copy(PERCH_UP).multiplyScalar(input.foot).add(input.perch);
  }

  private hoverPoint(input: MotionInput) {
    const p = this.restPoint(input);
    p.y += input.size * 0.5;
    p.z += 0.15;
    return p;
  }

  private orient(input: MotionInput, dt: number) {
    const standing = this.phase === 'perched' || (this.phase === 'landing' && this.inPhase > 0.3);
    const forward = this.a, up = this.b;
    let bank = 0;
    if (standing) {
      forward.set(this.side * 0.8, 0.42, 0.24);
      up.copy(PERCH_UP);
      if (!input.calm) up.x += 0.035 * Math.sin(this.time * 0.9) + clamp(-this.velocity.x * 0.05, -0.2, 0.2);
    } else {
      if (this.phase === 'noticing') forward.copy(input.perch).sub(this.position);
      else forward.copy(this.velocity);
      if (forward.lengthSq() > 0.02) {
        // flatten climb so the body never stands on its tail
        forward.normalize();
        forward.y *= 0.55;
        forward.z = forward.z * 0.5 + 0.12;
        forward.normalize();
        const before = Math.atan2(this.heading.y, this.heading.x);
        this.heading.lerp(forward, damp(this.phase === 'noticing' ? 7 : 2.6, dt)).normalize();
        let turn = Math.atan2(this.heading.y, this.heading.x) - before;
        if (turn > Math.PI) turn -= 2 * Math.PI;
        if (turn < -Math.PI) turn += 2 * Math.PI;
        bank = clamp((turn / dt) * 0.22, -0.4, 0.4);
      }
      forward.copy(this.heading);
      up.copy(FLIGHT_UP);
      // flare: pitch the nose up just before touchdown
      if (this.phase === 'landing') forward.y += 0.5;
    }
    const right = this.c.crossVectors(up, forward).normalize();
    up.addScaledVector(right, input.calm ? 0 : bank);
    right.crossVectors(up, forward).normalize();
    forward.normalize();
    up.crossVectors(forward, right).normalize();
    this.target.setFromRotationMatrix(this.basis.makeBasis(right, up, forward));
    this.quaternion.slerp(this.target, damp(standing ? 5 : 6, dt));
  }
}
