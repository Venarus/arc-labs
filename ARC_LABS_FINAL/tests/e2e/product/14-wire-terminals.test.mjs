/**
 * End-to-end: jumper wires on the terminals of a part, in the real application.
 *
 * The example "Buton ile LED" has a 9 V battery beside the breadboard, wired from its two studs
 * to two holes. Its wires used to leave the studs downwards, run through the cell and come out
 * of its side. Here the example is opened from the welcome screen and the wires are measured in
 * the 3D view that draws them: none of their points lies inside the battery, the battery wears
 * its snap connector, and nothing of that changes what is connected to what. The battery is
 * then dragged to the other side of the board with the mouse; the wires follow and stay outside.
 */
import { test } from 'node:test';
import { assert, byId, closeApp, componentOf, createUserDataDir, launchApp, openSample, partNetsOf, removeDir, screenshot, settleCamera, waitForModules } from '../harness.mjs';

/** What the 3D view draws for the wires that are attached to one component. */
function wiresAt(page, componentId) {
  return page.evaluate((id) => {
    const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
    const { scene } = engine.debug;
    scene.wires.flush();
    const pose = scene.poses.get(id);
    const inverse = scene.poses.inverseOf(id).elements;
    const { min, max } = pose.definition.localBounds;
    const margin = 0.1;
    const report = [];
    for (const wire of engine.getProject().wires) {
      const end = wire.start.pin?.componentId === id ? 'start' : wire.end.pin?.componentId === id ? 'end' : null;
      if (end === null) continue;
      const polyline = scene.wires.getPolyline(wire.id);
      let inside = 0;
      let lowest = Infinity;
      for (let index = 0; index < polyline.count; index += 1) {
        const wx = polyline.points[index * 3];
        const wy = polyline.points[index * 3 + 1];
        const wz = polyline.points[index * 3 + 2];
        const x = inverse[0] * wx + inverse[4] * wy + inverse[8] * wz + inverse[12];
        const y = inverse[1] * wx + inverse[5] * wy + inverse[9] * wz + inverse[13];
        const z = inverse[2] * wx + inverse[6] * wy + inverse[10] * wz + inverse[14];
        if (x > min.x + margin && x < max.x - margin && y > min.y + margin && y < max.y - margin && z > min.z + margin && z < max.z - margin) inside += 1;
        lowest = Math.min(lowest, wy);
      }
      const anchor = scene.wires.getEndPosition(wire.id, end);
      report.push({ id: wire.id, samples: polyline.count, inside, lowest, anchorHeight: anchor.y - pose.matrix.elements[13] });
    }
    return report;
  }, componentId);
}

/** Instanced connector bodies of the wire layer: [housings, tips, snap caps or plugs...]. */
function connectorCounts(page) {
  return page.evaluate(() => {
    const { scene } = window.__NOTREDA_ENGINE_PROBE__.engine().debug;
    scene.wires.flush();
    return scene.wiresRoot.children.filter((child) => child.isInstancedMesh).map((mesh) => mesh.count);
  });
}

test('the wires of the 9 V battery leave its studs through a snap connector and never run through the cell', async () => {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await openSample(page, 'led-buton');
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    // The connector of a contact is written in the model: wait until every model is on the bench.
    await page.waitForFunction(() => {
      const stats = window.__NOTREDA_ENGINE_PROBE__.engine().getStats().scene;
      return stats.instances > 0 && stats.instancesWithAsset === stats.instances;
    }, undefined, { timeout: 30_000 });
    const netsBefore = await partNetsOf(page);

    const battery = await componentOf(page, 'BT1');
    assert.ok(battery, 'the example has the battery BT1');
    const wires = await wiresAt(page, battery.id);
    assert.equal(wires.length, 2, 'two wires are attached to the battery');
    for (const wire of wires) {
      assert.equal(wire.inside, 0, `no point of wire ${wire.id} lies inside the battery (${wire.samples} samples)`);
      // The wire still ends on the stud, on top of the cell (48.5 mm above its foot).
      assert.ok(Math.abs(wire.anchorHeight - 48.5) < 0.01, `the wire ends on the stud (${wire.anchorHeight} mm)`);
      assert.ok(wire.lowest > 0.5, 'the wire does not sink into the bench');
    }
    // Two plugged ends and two sleeves of the leads, plus the strap (once per wired stud); no
    // loose tips; and the snap connector: a cap on either stud, drawn for each of the two wires.
    const [housings, tips, caps] = await connectorCounts(page);
    assert.equal(housings, 6);
    assert.equal(tips, 0);
    assert.equal(caps, 4);

    // A close look at the battery for the manual.
    await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.setState({ workspaceFullscreen: true }));
    await page.evaluate((target) => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      engine.setSelection({ components: [], wires: [] });
      engine.setCameraState({ projection: 'perspective', target, distance: 215, azimuth: 24, polar: 60 }, { animate: false });
    }, { x: battery.transform.position.x + 38, y: 26, z: battery.transform.position.z });
    await settleCamera(page);
    await page.mouse.move(8, 500);
    await page.waitForTimeout(300);
    await screenshot(page, 'urun-35-pil-basligi');
    await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.setState({ workspaceFullscreen: false }));

    // The battery is moved to the other side of the board, by a command as the move tool issues it.
    const moved = await page.evaluate((id) => {
      const engine = window.__NOTREDA_ENGINE_PROBE__.engine();
      const component = engine.getProject().components.find((entry) => entry.id === id);
      const board = engine.getProject().components.find((entry) => entry.definitionId.startsWith('breadboard'));
      const target = { x: board.transform.position.x + (board.transform.position.x - component.transform.position.x), y: component.transform.position.y, z: component.transform.position.z + 18 };
      return engine.transformComponent(id, { position: target, rotation: { x: 0, y: 90, z: 0 } });
    }, battery.id);
    assert.equal(moved, true, 'the battery can be moved to the other side of the board');
    await page.waitForFunction((id) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((entry) => entry.id === id).transform.rotation.y === 90, battery.id);
    for (const wire of await wiresAt(page, battery.id)) {
      assert.equal(wire.inside, 0, `after the move no point of wire ${wire.id} lies inside the battery`);
      assert.ok(Math.abs(wire.anchorHeight - 48.5) < 0.01);
    }

    // Drawing is not connectivity: the nets are what they were.
    assert.deepEqual(await partNetsOf(page), netsBefore);
    assert.deepEqual(consoleErrors, [], 'no console error');
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});
