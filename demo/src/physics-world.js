import * as THREE from 'three';
import initJolt from 'jolt-physics/wasm';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

let joltInitPromise;
let rapierInitPromise;

function createCollisionLayers(Jolt, settings) {
  const nonMoving = 0;
  const moving = 1;
  const layerFilter = new Jolt.ObjectLayerPairFilterTable(2);
  layerFilter.EnableCollision(nonMoving, moving);
  layerFilter.EnableCollision(moving, moving);

  const staticBroadPhase = new Jolt.BroadPhaseLayer(0);
  const movingBroadPhase = new Jolt.BroadPhaseLayer(1);
  const broadPhase = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
  broadPhase.MapObjectToBroadPhaseLayer(nonMoving, staticBroadPhase);
  broadPhase.MapObjectToBroadPhaseLayer(moving, movingBroadPhase);

  settings.mObjectLayerPairFilter = layerFilter;
  settings.mBroadPhaseLayerInterface = broadPhase;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
    broadPhase,
    2,
    layerFilter,
    2
  );
  Jolt.destroy(staticBroadPhase);
  Jolt.destroy(movingBroadPhase);

  return { nonMoving, moving };
}

export class PhysicsWorld {
  static FIXED_STEP = 1 / 60;

  constructor({ engine, ground, surfaces, dominoes, pivots, balls }) {
    this.engine = engine;
    this.ground = ground;
    this.surfaces = surfaces;
    this.dominoes = dominoes;
    this.pivots = pivots;
    this.balls = balls;
    this.pendingDominoImpacts = [];
    this.Jolt = null;
    this.jolt = null;
    this.bodyInterface = null;
    this.joltContactListener = null;
    this.joltDominoesByBodyPointer = new Map();
    this.Rapier = null;
    this.rapierWorld = null;
    this.rapierEventQueue = null;
    this.rapierDominoesByColliderHandle = new Map();
    this.joltShapeCache = new Map();
  }

  async initialize() {
    if (this.engine === 'jolt') {
      await this.createJoltWorld();
    } else {
      await this.createRapierWorld();
    }
  }

  setTransform(body, position, rotation) {
    if (this.engine === 'jolt') {
      const Jolt = this.Jolt;
      const joltPosition = new Jolt.RVec3(position.x, position.y, position.z);
      const joltRotation = new Jolt.Quat(rotation.x, rotation.y, rotation.z, rotation.w);
      this.bodyInterface.SetPositionAndRotation(
        body.GetID(),
        joltPosition,
        joltRotation,
        Jolt.EActivation_Activate
      );
      const zero = new Jolt.Vec3(0, 0, 0);
      this.bodyInterface.SetLinearVelocity(body.GetID(), zero);
      this.bodyInterface.SetAngularVelocity(body.GetID(), zero);
      Jolt.destroy(joltPosition);
      Jolt.destroy(joltRotation);
      Jolt.destroy(zero);
    } else {
      body.setTranslation(position, true);
      body.setRotation(rotation, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  setAngularVelocity(body, velocity) {
    if (this.engine === 'jolt') {
      const angularVelocity = new this.Jolt.Vec3(velocity.x, velocity.y, velocity.z);
      this.bodyInterface.SetAngularVelocity(body.GetID(), angularVelocity);
      this.Jolt.destroy(angularVelocity);
    } else {
      body.setAngvel(velocity, true);
    }
  }

  getTransform(body) {
    if (this.engine === 'jolt') {
      const position = body.GetPosition();
      const rotation = body.GetRotation();
      return {
        position: { x: position.GetX(), y: position.GetY(), z: position.GetZ() },
        rotation: {
          x: rotation.GetX(),
          y: rotation.GetY(),
          z: rotation.GetZ(),
          w: rotation.GetW()
        }
      };
    }

    return {
      position: body.translation(),
      rotation: body.rotation()
    };
  }

  step() {
    if (this.engine === 'jolt') {
      this.jolt.Step(PhysicsWorld.FIXED_STEP, 1);
    } else {
      this.rapierWorld.step(this.rapierEventQueue);
      this.rapierEventQueue.drainCollisionEvents((handle1, handle2, started) => {
        const domino1 = this.rapierDominoesByColliderHandle.get(handle1);
        const domino2 = this.rapierDominoesByColliderHandle.get(handle2);
        if (started && domino1 && domino2) {
          this.recordDominoImpact(domino1, domino2);
        }
      });
    }
  }

  getDominoMotionSpeed(domino) {
    if (this.engine === 'jolt') {
      const linear = domino.body.GetLinearVelocity();
      const angular = domino.body.GetAngularVelocity();
      return Math.hypot(linear.GetX(), linear.GetY(), linear.GetZ())
        + Math.hypot(angular.GetX(), angular.GetY(), angular.GetZ()) * domino.size.y / 2;
    }

    const linear = domino.body.linvel();
    const angular = domino.body.angvel();
    return Math.hypot(linear.x, linear.y, linear.z)
      + Math.hypot(angular.x, angular.y, angular.z) * domino.size.y / 2;
  }

  recordDominoImpact(domino1, domino2) {
    let struckDomino;
    if (domino1.chainId !== null
      && domino1.chainId === domino2.chainId
      && domino1.chainIndex !== domino2.chainIndex) {
      struckDomino = domino1.chainIndex < domino2.chainIndex ? domino2 : domino1;
    } else if (domino1.fallen !== domino2.fallen) {
      struckDomino = domino1.fallen ? domino2 : domino1;
    } else {
      const speed1 = this.getDominoMotionSpeed(domino1);
      const speed2 = this.getDominoMotionSpeed(domino2);
      struckDomino = speed1 < speed2 ? domino1 : domino2;
    }
    this.pendingDominoImpacts.push(struckDomino);
  }

  consumeDominoImpacts() {
    return this.pendingDominoImpacts.splice(0);
  }

  dispose() {
    if (this.jolt && this.Jolt) {
      this.Jolt.destroy(this.jolt);
      this.jolt = null;
      this.bodyInterface = null;
    }
    if (this.joltContactListener && this.Jolt) {
      this.Jolt.destroy(this.joltContactListener);
      this.joltContactListener = null;
    }
    this.joltDominoesByBodyPointer.clear();
    this.pendingDominoImpacts = [];
    for (const shape of this.joltShapeCache.values()) shape.Release();
    this.joltShapeCache.clear();
    if (this.rapierEventQueue) {
      this.rapierEventQueue.free();
      this.rapierEventQueue = null;
    }
    this.rapierDominoesByColliderHandle.clear();
    if (this.rapierWorld) {
      this.rapierWorld.free();
      this.rapierWorld = null;
    }
    for (const domino of this.dominoes) domino.body = null;
    for (const pivot of this.pivots) pivot.body = null;
    for (const ball of this.balls) ball.body = null;
  }

  async loadJolt() {
    if (!joltInitPromise) {
      joltInitPromise = initJolt({ locateFile: () => joltWasmUrl });
    }
    this.Jolt = await joltInitPromise;
  }

  async loadRapier() {
    if (!rapierInitPromise) {
      rapierInitPromise = import('@dimforge/rapier3d-compat').then(async (module) => {
        await module.default.init();
        return module.default;
      });
    }
    this.Rapier = await rapierInitPromise;
  }

  addJoltBody(shape, position, rotation, motionType, layer, properties = {}) {
    const Jolt = this.Jolt;
    const creationSettings = new Jolt.BodyCreationSettings(
      shape,
      position,
      rotation,
      motionType,
      layer
    );
    creationSettings.mFriction = properties.friction ?? 0.8;
    creationSettings.mRestitution = properties.restitution ?? 0.02;
    if (motionType === Jolt.EMotionType_Dynamic) {
      creationSettings.mMotionQuality = Jolt.EMotionQuality_LinearCast;
      creationSettings.mLinearDamping = properties.linearDamping ?? 0.02;
      creationSettings.mAngularDamping = properties.angularDamping ?? 0.02;
    }

    const body = this.bodyInterface.CreateBody(creationSettings);
    this.bodyInterface.AddBody(body.GetID(), Jolt.EActivation_Activate);
    Jolt.destroy(creationSettings);
    Jolt.destroy(position);
    Jolt.destroy(rotation);
    return body;
  }

  createJoltBoxShape(size, convexRadius) {
    const Jolt = this.Jolt;
    const key = `box:${size.x}:${size.y}:${size.z}:${convexRadius}`;
    if (this.joltShapeCache.has(key)) return this.joltShapeCache.get(key);
    const halfExtents = new Jolt.Vec3(size.x / 2, size.y / 2, size.z / 2);
    const shape = new Jolt.BoxShape(halfExtents, convexRadius, null);
    Jolt.destroy(halfExtents);
    shape.AddRef();
    this.joltShapeCache.set(key, shape);
    return shape;
  }

  createJoltSphereShape(radius) {
    const key = `sphere:${radius}`;
    if (this.joltShapeCache.has(key)) return this.joltShapeCache.get(key);
    const shape = new this.Jolt.SphereShape(radius);
    shape.AddRef();
    this.joltShapeCache.set(key, shape);
    return shape;
  }

  createJoltHinge(pivot, body, fixedBody) {
    const Jolt = this.Jolt;
    const settings = new Jolt.HingeConstraintSettings();
    settings.mSpace = Jolt.EConstraintSpace_WorldSpace;
    const point1 = new Jolt.RVec3(pivot.anchor.x, pivot.anchor.y, pivot.anchor.z);
    const point2 = new Jolt.RVec3(pivot.anchor.x, pivot.anchor.y, pivot.anchor.z);
    const axisVector = new THREE.Vector3(
      pivot.worldAxis.x,
      pivot.worldAxis.y,
      pivot.worldAxis.z
    );
    const reference = Math.abs(axisVector.z) < 0.9
      ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(1, 0, 0);
    const normalVector = axisVector.clone().cross(reference).normalize();
    const axis = new Jolt.Vec3(axisVector.x, axisVector.y, axisVector.z);
    const normal = new Jolt.Vec3(normalVector.x, normalVector.y, normalVector.z);
    settings.set_mPoint1(point1);
    settings.set_mPoint2(point2);
    settings.set_mHingeAxis1(axis);
    settings.set_mHingeAxis2(axis);
    settings.set_mNormalAxis1(normal);
    settings.set_mNormalAxis2(normal);
    settings.mMaxFrictionTorque = pivot.maxFrictionTorque;
    const hinge = settings.Create(body, fixedBody);
    this.jolt.GetPhysicsSystem().AddConstraint(hinge);
    Jolt.destroy(point1);
    Jolt.destroy(point2);
    Jolt.destroy(axis);
    Jolt.destroy(normal);
    Jolt.destroy(settings);
  }

  async createJoltWorld() {
    await this.loadJolt();
    const Jolt = this.Jolt;
    const settings = new Jolt.JoltSettings();
    settings.mMaxWorkerThreads = 1;
    const layers = createCollisionLayers(Jolt, settings);
    this.jolt = new Jolt.JoltInterface(settings);
    Jolt.destroy(settings);
    this.bodyInterface = this.jolt.GetPhysicsSystem().GetBodyInterface();

    const groundSize = {
      x: this.ground.width,
      y: this.ground.thickness,
      z: this.ground.depth
    };
    const groundShape = this.createJoltBoxShape(groundSize, 0.02);
    const groundBody = this.addJoltBody(
      groundShape,
      new Jolt.RVec3(
        this.ground.centerX,
        -this.ground.thickness / 2,
        0
      ),
      new Jolt.Quat(0, 0, 0, 1),
      Jolt.EMotionType_Static,
      layers.nonMoving,
      { friction: this.ground.friction }
    );

    for (const surface of this.surfaces) {
      const shape = this.createJoltBoxShape(surface.size, 0.02);
      this.addJoltBody(
        shape,
        new Jolt.RVec3(
          surface.position.x,
          surface.position.y,
          surface.position.z
        ),
        new Jolt.Quat(
          surface.rotation.x,
          surface.rotation.y,
          surface.rotation.z,
          surface.rotation.w
        ),
        Jolt.EMotionType_Static,
        layers.nonMoving,
        { friction: surface.friction }
      );
    }

    for (const domino of this.dominoes) {
      const shape = this.createJoltBoxShape(domino.size, 0.012);
      domino.body = this.addJoltBody(
        shape,
        new Jolt.RVec3(
          domino.pose.position.x,
          domino.pose.position.y,
          domino.pose.position.z
        ),
        new Jolt.Quat(
          domino.pose.rotation.x,
          domino.pose.rotation.y,
          domino.pose.rotation.z,
          domino.pose.rotation.w
        ),
        Jolt.EMotionType_Dynamic,
        layers.moving,
        domino
      );
      this.joltDominoesByBodyPointer.set(Jolt.getPointer(domino.body), domino);
    }

    const dominoInverseMass = this.dominoes[0].body.GetMotionProperties().GetInverseMass();
    for (const pivot of this.pivots) {
      const shape = this.createJoltBoxShape(pivot.size, 0.01);
      pivot.body = this.addJoltBody(
        shape,
        new Jolt.RVec3(
          pivot.pose.position.x,
          pivot.pose.position.y,
          pivot.pose.position.z
        ),
        new Jolt.Quat(
          pivot.pose.rotation.x,
          pivot.pose.rotation.y,
          pivot.pose.rotation.z,
          pivot.pose.rotation.w
        ),
        Jolt.EMotionType_Dynamic,
        layers.moving,
        pivot
      );
      pivot.body.GetMotionProperties().ScaleToMass(pivot.massRatio / dominoInverseMass);
      this.createJoltHinge(pivot, pivot.body, groundBody);
    }

    for (const ball of this.balls) {
      const shape = this.createJoltSphereShape(ball.radius);
      ball.body = this.addJoltBody(
        shape,
        new Jolt.RVec3(
          ball.pose.position.x,
          ball.pose.position.y,
          ball.pose.position.z
        ),
        new Jolt.Quat(
          ball.pose.rotation.x,
          ball.pose.rotation.y,
          ball.pose.rotation.z,
          ball.pose.rotation.w
        ),
        Jolt.EMotionType_Dynamic,
        layers.moving,
        ball
      );
    }

    this.joltContactListener = new Jolt.ContactListenerJS();
    this.joltContactListener.OnContactValidate = () =>
      Jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    this.joltContactListener.OnContactAdded = (body1, body2) => {
      const domino1 = this.joltDominoesByBodyPointer.get(body1);
      const domino2 = this.joltDominoesByBodyPointer.get(body2);
      if (domino1 && domino2) {
        this.recordDominoImpact(domino1, domino2);
      }
    };
    this.joltContactListener.OnContactPersisted = () => {};
    this.joltContactListener.OnContactRemoved = () => {};
    this.jolt.GetPhysicsSystem().SetContactListener(this.joltContactListener);
  }

  async createRapierWorld() {
    await this.loadRapier();
    const Rapier = this.Rapier;
    this.rapierWorld = new Rapier.World({ x: 0, y: -9.81, z: 0 });
    this.rapierWorld.timestep = PhysicsWorld.FIXED_STEP;
    this.rapierEventQueue = new Rapier.EventQueue(true);

    const groundBody = this.rapierWorld.createRigidBody(
      Rapier.RigidBodyDesc.fixed()
        .setTranslation(
          this.ground.centerX,
          -this.ground.thickness / 2,
          0
        )
    );
    this.rapierWorld.createCollider(
      Rapier.ColliderDesc.cuboid(
        this.ground.width / 2,
        this.ground.thickness / 2,
        this.ground.depth / 2
      ).setFriction(this.ground.friction),
      groundBody
    );

    for (const surface of this.surfaces) {
      const body = this.rapierWorld.createRigidBody(
        Rapier.RigidBodyDesc.fixed()
          .setTranslation(
            surface.position.x,
            surface.position.y,
            surface.position.z
          )
          .setRotation(surface.rotation)
      );
      const collider = Rapier.ColliderDesc.cuboid(
        surface.size.x / 2,
        surface.size.y / 2,
        surface.size.z / 2
      ).setFriction(surface.friction);
      if (surface.isRamp) {
        collider.setFrictionCombineRule(Rapier.CoefficientCombineRule.Min);
      }
      this.rapierWorld.createCollider(collider, body);
    }

    for (const domino of this.dominoes) {
      const body = this.rapierWorld.createRigidBody(
        Rapier.RigidBodyDesc.dynamic()
          .setTranslation(
            domino.pose.position.x,
            domino.pose.position.y,
            domino.pose.position.z
          )
          .setRotation(domino.pose.rotation)
          .setLinearDamping(domino.linearDamping)
          .setAngularDamping(domino.angularDamping)
          .setCcdEnabled(true)
      );
      const colliderDesc = Rapier.ColliderDesc.cuboid(
        domino.size.x / 2,
        domino.size.y / 2,
        domino.size.z / 2
      ).setFriction(domino.friction)
        .setRestitution(domino.restitution)
        .setActiveEvents(Rapier.ActiveEvents.COLLISION_EVENTS);
      const collider = this.rapierWorld.createCollider(colliderDesc, body);
      this.rapierDominoesByColliderHandle.set(collider.handle, domino);
      domino.body = body;
    }

    for (const pivot of this.pivots) {
      const inverseRotation = pivot.pose.rotation.clone().invert();
      const localAnchor = pivot.anchor.clone()
        .sub(pivot.pose.position)
        .applyQuaternion(inverseRotation);
      const localAxis = new THREE.Vector3(
        pivot.worldAxis.x,
        pivot.worldAxis.y,
        pivot.worldAxis.z
      ).applyQuaternion(inverseRotation).normalize();
      const pivotBody = this.rapierWorld.createRigidBody(
        Rapier.RigidBodyDesc.fixed()
          .setTranslation(
            pivot.anchor.x,
            pivot.anchor.y,
            pivot.anchor.z
          )
          .setRotation(pivot.pose.rotation)
      );
      const body = this.rapierWorld.createRigidBody(
        Rapier.RigidBodyDesc.dynamic()
          .setTranslation(
            pivot.pose.position.x,
            pivot.pose.position.y,
            pivot.pose.position.z
          )
          .setRotation(pivot.pose.rotation)
          .setLinearDamping(pivot.linearDamping)
          .setAngularDamping(pivot.angularDamping)
          .setCcdEnabled(true)
      );
      const collider = Rapier.ColliderDesc.cuboid(
        pivot.size.x / 2,
        pivot.size.y / 2,
        pivot.size.z / 2
      ).setFriction(pivot.friction).setRestitution(pivot.restitution).setMass(
        this.dominoes[0].body.mass() * pivot.massRatio
      );
      this.rapierWorld.createCollider(collider, body);
      pivot.body = body;
      this.rapierWorld.createImpulseJoint(
        Rapier.JointData.revolute(
          { x: localAnchor.x, y: localAnchor.y, z: localAnchor.z },
          { x: 0, y: 0, z: 0 },
          { x: localAxis.x, y: localAxis.y, z: localAxis.z }
        ),
        body,
        pivotBody,
        true
      );
    }

    for (const ball of this.balls) {
      const body = this.rapierWorld.createRigidBody(
        Rapier.RigidBodyDesc.dynamic()
          .setTranslation(
            ball.pose.position.x,
            ball.pose.position.y,
            ball.pose.position.z
          )
          .setRotation(ball.pose.rotation)
          .setLinearDamping(ball.linearDamping)
          .setAngularDamping(ball.angularDamping)
          .setCcdEnabled(true)
      );
      const collider = Rapier.ColliderDesc.ball(ball.radius)
        .setFriction(ball.friction)
        .setRestitution(ball.restitution);
      const combineRules = {
        min: Rapier.CoefficientCombineRule.Min,
        multiply: Rapier.CoefficientCombineRule.Multiply,
        max: Rapier.CoefficientCombineRule.Max,
        average: Rapier.CoefficientCombineRule.Average
      };
      collider.setFrictionCombineRule(combineRules[ball.frictionCombineRule]);
      this.rapierWorld.createCollider(collider, body);
      ball.body = body;
    }
  }
}
