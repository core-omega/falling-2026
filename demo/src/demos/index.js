import { CircleDemo } from './circle-demo.js';
import { ColorTestDemo } from './color-test-demo.js';
import { LineDemo } from './line-demo.js';
import { MultilevelDemo } from './multilevel-demo.js';
import { SwitchbackDemo } from './switchback-demo.js';

const DEMOS = Object.freeze({
  [LineDemo.ID]: LineDemo,
  [ColorTestDemo.ID]: ColorTestDemo,
  [CircleDemo.ID]: CircleDemo,
  [SwitchbackDemo.ID]: SwitchbackDemo,
  [MultilevelDemo.ID]: MultilevelDemo
});

export function createDemo(id) {
  const DemoType = DEMOS[id];
  if (!DemoType) throw new Error(`Unknown domino demo: ${id}`);
  return {
    ...new DemoType().create(),
    description: DemoType.DESCRIPTION
  };
}
