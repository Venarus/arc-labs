/** The reported motor / yellow meter / breadboard case, in the actual desktop renderer. */
import { test } from 'node:test';
import { assert, byId, closeApp, createProject, createUserDataDir, launchApp, removeDir, screenshot, settleCamera, waitForModules } from '../harness.mjs';

const meterType = 'ntc.lab.dt830b';
const motorType = 'ntc.dmr.17hs19-2004s1';

function measure(page, ids) {
  return page.evaluate(({ wire, meter }) => {
    const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
    const { wires, poses } = engine.debug.scene;
    const path = wires.getPolyline(wire);
    const authored = engine.getProject().wires.find((w) => w.id === wire);
    const { min, max } = poses.get(meter).definition.localBounds;
    const transform = poses.inverseOf(meter);
    const p = min.clone();
    // Independent check: march along every rendered chord at <= 0.15 mm, measure Euclidean
    // distance to the real library part's rotated bounds. Do not use the planner's verdict.
    const sample = (i) => p.clone().fromArray(path.points, 3 * i).applyMatrix4(transform);
    let minimum = Infinity;
    let inside = 0;
    for (let i = 1; i < path.count; i += 1) {
      const a = sample(i - 1);
      const b = sample(i);
      const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.15));
      for (let k = 0; k <= steps; k += 1) {
        p.lerpVectors(a, b, k / steps);
        const distance = Math.hypot(...['x', 'y', 'z'].map((axis) => Math.max(0, min[axis] - p[axis], p[axis] - max[axis])));
        if (distance === 0) inside += 1;
        minimum = Math.min(minimum, distance);
      }
    }
    return { inside, gap: minimum - (authored.diameter ?? 1.4) / 2, points: Array.from(path.points.slice(0, 3 * path.count)),
      wire: authored, nets: engine.getProject().nets };
  }, ids);
}

/** Test every drawn tube triangle, including the preview that follows the mouse. */
function triangleHits(page, meter, wire) {
  return page.evaluate(([owner, id]) => {
    const { scene } = window.__NOTREDA_ENGINE_PROBE__.engine().debug;
    scene.wires.flush();
    const box = scene.poses.get(owner).definition.localBounds;
    const inverse = scene.poses.inverseOf(owner);
    const mesh = scene.wiresRoot.children.find((child) => child.userData.notredaWireId === id);
    if (!mesh) throw new Error('The expected jumper is not drawn');
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute('position');
    const triangle = { a: box.min.clone(), b: box.min.clone(), c: box.min.clone() };
    let hits = 0;
    for (let offset = 0; offset < geometry.drawRange.count; offset += 3) {
      for (const [k, name] of ['a', 'b', 'c'].entries()) {
        triangle[name].fromBufferAttribute(positions, geometry.index.getX(offset + k)).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
      }
      if (box.intersectsTriangle(triangle)) hits += 1;
    }
    return { hits, total: geometry.drawRange.count / 3 };
  }, [meter, wire]);
}

test('a motor jumper clears the unrelated meter on placement, rotation and removal without changing pins, waypoints, or nets', async () => {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await createProject(page, 'Jumper açıklığı');
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
    async function place(type, x, z, rotation = 0) {
      await page.fill(byId('library-search'), type);
      await page.click(byId(`library-add-${type}`));
      await page.waitForFunction((id) => window.__NOTREDA_ENGINE_PROBE__.state().placing === id, type);
      const id = await page.evaluate(([x, z, yaw]) => window.__NOTREDA_ENGINE_PROBE__.engine().interaction.placeAt({ x, y: 0, z }, yaw), [x, z, rotation]);
      assert.ok(id, `${type} placed from the product library`);
      return id;
    }
    const motor = await place(motorType, -135, 0, 90);
    const board = await place('breadboard-half-400', 105, 6);
    const meter = await place(meterType, 0, -125);
    await page.fill(byId('library-search'), '');
    const wire = await page.evaluate(([motor, board]) => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      const id = engine.connectPins({ componentId: motor, pinId: 'p1' }, { componentId: board, pinId: 'a2' });
      if (!id) throw new Error('Pin connection failed');
      engine.setWireCurvature(id, 0.18);
      return id;
    }, [motor, board]);
    const ids = { motor, board, meter, wire };
    await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__.engine().getStats().scene.instancesWithAsset === 3);
    const before = await measure(page, ids);
    const move = (z, yaw) => page.evaluate(([id, z, yaw]) => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      return engine.transformComponent(id, { position: { x: 0, y: 0, z }, rotation: { x: 0, y: yaw, z: 0 } });
    }, [ids.meter, z, yaw]);
    assert.equal(await move(0, 0), true);
    await page.evaluate(() => {
      window.__NOTREDA_TEST_HOOK__.stores.ui.setState({ workspaceFullscreen: true });
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      engine.setSelection({ components: [], wires: [] });
      engine.setCameraState({ projection: 'perspective', target: { x: -6, y: 22, z: 0 }, distance: 335, azimuth: 14, polar: 67 }, { animate: false });
    });
    await settleCamera(page);
    await page.mouse.move(10, 485);
    const front = await measure(page, ids);
    assert.equal(front.inside, 0, `${front.inside} measured positions inside the multimeter`);
    assert.ok(front.gap >= 0.15, `insulation clears the case by ${front.gap.toFixed(3)} mm`);
    assert.notDeepEqual(front.points, before.points, 'placing an unconnected meter in the way changes the cable');
    assert.deepEqual(front.wire, before.wire);
    assert.deepEqual(front.nets, before.nets);
    const drawn = await triangleHits(page, ids.meter, ids.wire);
    assert.ok(drawn.total > 0);
    assert.equal(drawn.hits, 0, 'no triangle of the insulation crosses the case');
    console.log(`Motor / DT830B: ${drawn.hits}/${drawn.total} intersecting triangles; minimum insulation clearance ${front.gap.toFixed(3)} mm`);
    await screenshot(page, 'urun-36-jumper-multimetre');
    assert.equal(await move(0, 24), true);
    const turned = await measure(page, ids);
    assert.equal(turned.inside, 0);
    assert.ok(turned.gap >= 0.15);
    assert.deepEqual(turned.wire, before.wire);
    assert.deepEqual(turned.nets, before.nets);
    assert.equal(await move(-125, 0), true);
    assert.deepEqual((await measure(page, ids)).points, before.points, 'the natural curve returns as the meter is moved away');
    // Draw a second jumper using the mouse, with the meter already in the way. The draft
    // and the committed cable use one routing path. Hovering must not create a connection.
    assert.equal(await move(0, 0), true);
    await page.evaluate(() => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      engine.updateSettings({ wireCurvature: 0.18 });
      engine.setView('top', { animate: false });
      engine.fitAll({ animate: false });
    });
    await settleCamera(page);
    await page.click(byId('tool-wire'));
    const pins = await page.evaluate(({ motor, board }) => {
      const probe = window.__NOTREDA_ENGINE_PROBE__;
      return [probe.pinPage(motor, 'p4'), probe.pinPage(board, 'a5')];
    }, ids);
    assert.ok(pins.every((p) => p?.visible));
    await page.mouse.click(pins[0].x, pins[0].y);
    await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__.state().operation === 'wire-draft');
    await page.mouse.move(pins[1].x, pins[1].y, { steps: 8 });
    await page.waitForTimeout(150);
    const preview = await triangleHits(page, ids.meter, '\u0000draft');
    assert.ok(preview.total > 0);
    assert.equal(preview.hits, 0, 'the live preview clears the case too');
    assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.length), 1);
    await page.mouse.click(pins[1].x, pins[1].y);
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.length === 2);
    const second = await page.evaluate((original) => window.__NOTREDA_ENGINE_PROBE__.engine().getProject().wires.find((w) => w.id !== original), wire);
    assert.deepEqual(second.start.pin, { componentId: motor, pinId: 'p4' });
    assert.deepEqual(second.end.pin, { componentId: board, pinId: 'a5' });
    assert.deepEqual(await triangleHits(page, ids.meter, second.id), preview);
    await page.click(byId('tool-select'));
    assert.equal(await page.evaluate((id) => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      engine.setSelection({ components: [id], wires: [] });
      return engine.deleteSelection();
    }, meter), true);
    const restored = await page.evaluate((id) => {
      const line = window.__NOTREDA_ENGINE_PROBE__.engine().debug.scene.wires.getPolyline(id);
      return Array.from(line.points.slice(0, 3 * line.count));
    }, wire);
    assert.deepEqual(restored, before.points);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});
