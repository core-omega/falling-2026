import initJolt from 'jolt-physics/wasm';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

let joltInitPromise;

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

  const objectVsBroadPhase = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
    broadPhase,
    2,
    layerFilter,
    2
  );
  settings.mObjectLayerPairFilter = layerFilter;
  settings.mBroadPhaseLayerInterface = broadPhase;
  settings.mObjectVsBroadPhaseLayerFilter = objectVsBroadPhase;
  Jolt.destroy(staticBroadPhase);
  Jolt.destroy(movingBroadPhase);

  return { nonMoving, moving, layerFilter, broadPhase, objectVsBroadPhase };
}

export class JoltWorld {
  constructor() {
    this.Jolt = null;
    this.world = null;
    this.bodyInterface = null;
    this.layers = null;
    this.boxShapes = new Map();
    this.sphereShapes = new Map();
  }

  async initialize() {
    if (!joltInitPromise) {
      joltInitPromise = initJolt({ locateFile: () => joltWasmUrl });
    }
    this.Jolt = await joltInitPromise;

    const settings = new this.Jolt.JoltSettings();
    settings.mMaxWorkerThreads = 1;
    this.layers = createCollisionLayers(this.Jolt, settings);
    this.world = new this.Jolt.JoltInterface(settings);
    this.Jolt.destroy(settings);
    this.bodyInterface = this.world.GetPhysicsSystem().GetBodyInterface();

    const gravity = new this.Jolt.Vec3(0, -9.81, 0);
    this.world.GetPhysicsSystem().SetGravity(gravity);
    this.Jolt.destroy(gravity);
  }

  createBoxShape(size) {
    const key = `${size.x}:${size.y}:${size.z}`;
    if (this.boxShapes.has(key)) return this.boxShapes.get(key);

    const halfExtents = new this.Jolt.Vec3(size.x / 2, size.y / 2, size.z / 2);
    const shape = new this.Jolt.BoxShape(halfExtents, 0.012, null);
    this.Jolt.destroy(halfExtents);
    shape.AddRef();
    this.boxShapes.set(key, shape);
    return shape;
  }

  createBoxBody({
    size,
    position,
    rotation,
    dynamic,
    kinematic = false,
    friction = 0.8,
    restitution = 0.01,
    angularVelocity,
    linearDamping = 0.02,
    angularDamping = 0.02
  }) {
    const Jolt = this.Jolt;
    const shape = this.createBoxShape(size);
    const bodyPosition = new Jolt.RVec3(position.x, position.y, position.z);
    const bodyRotation = new Jolt.Quat(
      rotation.x,
      rotation.y,
      rotation.z,
      rotation.w
    );
    const bodySettings = new Jolt.BodyCreationSettings(
      shape,
      bodyPosition,
      bodyRotation,
      kinematic ? Jolt.EMotionType_Kinematic : dynamic ? Jolt.EMotionType_Dynamic : Jolt.EMotionType_Static,
      dynamic || kinematic ? this.layers.moving : this.layers.nonMoving
    );
    const initialAngularVelocity = angularVelocity
      ? new Jolt.Vec3(angularVelocity.x, angularVelocity.y, angularVelocity.z)
      : null;
    bodySettings.mFriction = friction;
    bodySettings.mRestitution = restitution;
    if (dynamic) {
      bodySettings.mMotionQuality = Jolt.EMotionQuality_LinearCast;
      bodySettings.mLinearDamping = linearDamping;
      bodySettings.mAngularDamping = angularDamping;
    }
    if (initialAngularVelocity) {
      bodySettings.mAngularVelocity = initialAngularVelocity;
    }

    const body = this.bodyInterface.CreateBody(bodySettings);
    this.bodyInterface.AddBody(
      body.GetID(),
      dynamic || kinematic ? Jolt.EActivation_Activate : Jolt.EActivation_DontActivate
    );
    if (dynamic) this.bodyInterface.ActivateBody(body.GetID());
    Jolt.destroy(bodySettings);
    Jolt.destroy(bodyPosition);
    Jolt.destroy(bodyRotation);
    if (initialAngularVelocity) Jolt.destroy(initialAngularVelocity);
    return body;
  }

  setAngularVelocity(body, x, y, z) {
    const velocity = new this.Jolt.Vec3(x, y, z);
    this.bodyInterface.SetAngularVelocity(body.GetID(), velocity);
    this.bodyInterface.ActivateBody(body.GetID());
    this.Jolt.destroy(velocity);
  }

  createSphereBody({ radius, position, velocity, dynamic = true, kinematic = false,
    restitution = dynamic ? 0.15 : 0.95, planar = false, gravityFactor }) {
    const Jolt = this.Jolt;
    let shape = this.sphereShapes.get(radius);
    if (!shape) {
      shape = new Jolt.SphereShape(radius);
      shape.AddRef();
      this.sphereShapes.set(radius, shape);
    }
    const point = new Jolt.RVec3(position.x, position.y, position.z);
    const rotation = new Jolt.Quat(0, 0, 0, 1);
    const moving = kinematic || dynamic;
    const motion = kinematic ? Jolt.EMotionType_Kinematic : dynamic ? Jolt.EMotionType_Dynamic : Jolt.EMotionType_Static;
    const settings = new Jolt.BodyCreationSettings(shape, point, rotation,
      motion, moving ? this.layers.moving : this.layers.nonMoving);
    if (dynamic && !kinematic) settings.mMotionQuality = Jolt.EMotionQuality_LinearCast;
    if (planar || gravityFactor !== undefined) {
      settings.mAllowedDOFs = Jolt.EAllowedDOFs_TranslationX | Jolt.EAllowedDOFs_TranslationZ;
      if (!planar) settings.mAllowedDOFs |= Jolt.EAllowedDOFs_TranslationY;
      settings.mGravityFactor = planar ? 0 : gravityFactor;
      settings.mLinearDamping = 0.01;
      settings.mFriction = 0;
    }
    settings.mRestitution = restitution;
    const body = this.bodyInterface.CreateBody(settings);
    this.bodyInterface.AddBody(body.GetID(), moving ? Jolt.EActivation_Activate : Jolt.EActivation_DontActivate);
    if (dynamic && !kinematic && velocity) this.setLinearVelocity(body, velocity);
    Jolt.destroy(settings);
    Jolt.destroy(point);
    Jolt.destroy(rotation);
    return body;
  }

  moveKinematic(body, position, deltaSeconds, yaw = 0) {
    const point = new this.Jolt.RVec3(position.x, position.y, position.z);
    const rotation = new this.Jolt.Quat(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    this.bodyInterface.MoveKinematic(body.GetID(), point, rotation, deltaSeconds);
    this.Jolt.destroy(point);
    this.Jolt.destroy(rotation);
  }

  setLinearVelocity(body, velocity) {
    const vector = new this.Jolt.Vec3(velocity.x, velocity.y, velocity.z);
    this.bodyInterface.SetLinearVelocity(body.GetID(), vector);
    this.bodyInterface.ActivateBody(body.GetID());
    this.Jolt.destroy(vector);
  }

  onContactAdded(callback) {
    const Jolt = this.Jolt;
    const listener = new Jolt.ContactListenerJS();
    listener.OnContactValidate = () => Jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    listener.OnContactAdded = callback;
    listener.OnContactPersisted = () => {};
    listener.OnContactRemoved = () => {};
    this.world.GetPhysicsSystem().SetContactListener(listener);
    this.contactListener = listener;
  }

  bodyPointer(body) {
    return this.Jolt.getPointer(body);
  }

  removeBody(body) {
    if (!this.bodyInterface || !body) return;
    const bodyId = body.GetID();
    this.bodyInterface.RemoveBody(bodyId);
    this.bodyInterface.DestroyBody(bodyId);
  }

  step(deltaSeconds) {
    this.world.Step(deltaSeconds, 1);
  }

  getTransform(body) {
    const position = body.GetPosition();
    const rotation = body.GetRotation();
    return {
      position: {
        x: position.GetX(),
        y: position.GetY(),
        z: position.GetZ()
      },
      rotation: {
        x: rotation.GetX(),
        y: rotation.GetY(),
        z: rotation.GetZ(),
        w: rotation.GetW()
      }
    };
  }

  dispose() {
    if (!this.Jolt) return;
    const Jolt = this.Jolt;
    if (this.world) {
      Jolt.destroy(this.world);
      this.world = null;
      this.bodyInterface = null;
    }
    if (this.contactListener) {
      Jolt.destroy(this.contactListener);
      this.contactListener = null;
    }
    for (const shape of this.boxShapes.values()) shape.Release();
    this.boxShapes.clear();
    for (const shape of this.sphereShapes.values()) shape.Release();
    this.sphereShapes.clear();
    this.layers = null;
  }
}
