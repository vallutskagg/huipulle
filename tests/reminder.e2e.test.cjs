const assert = require('node:assert/strict');

const { buildReminderPlan, createReminderGroupKey, createReminderSignature } = require('../tmp-tests-dist/lib/reminder-planner.js');

function run(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

run('daily goal always resolves to daily reminder at selected time', () => {
  const goal = {
    id: 'g-daily',
    title: 'Liiku',
    type: 'daily',
    reminderTime: '09:30',
    reminderFrequency: 'monthly',
    status: 'active',
  };

  const plan = buildReminderPlan(goal);
  assert.ok(plan);
  assert.equal(plan.frequency, 'daily');
  assert.equal(plan.hour, 9);
  assert.equal(plan.minute, 30);
  assert.equal(createReminderGroupKey(plan), 'daily|9:30');
});

run('monthly goal resolves to monthly reminder and runs once per month day', () => {
  const goal = {
    id: 'g-monthly',
    title: 'Säästä rahaa',
    type: 'monthly',
    reminderTime: '20:05',
    monthDay: 15,
    status: 'active',
  };

  const plan = buildReminderPlan(goal);
  assert.ok(plan);
  assert.equal(plan.frequency, 'monthly');
  assert.equal(plan.day, 15);
  assert.equal(plan.hour, 20);
  assert.equal(plan.minute, 5);
  assert.equal(createReminderGroupKey(plan), 'monthly|15|20:5');
});

run('legacy monthly goal fallback stays deterministic', () => {
  const goal = {
    id: 'g-legacy-monthly',
    title: 'Lue',
    type: 'monthly',
    reminderTime: '08:00',
    status: 'active',
  };

  const plan = buildReminderPlan(goal);
  assert.ok(plan);
  assert.equal(plan.frequency, 'monthly');
  assert.equal(plan.day, 1);
});

run('reminder signature is stable regardless of goal order', () => {
  const plan = {
    frequency: 'daily',
    hour: 19,
    minute: 0,
  };
  const goalsA = [
    { id: 'b', title: 'B' },
    { id: 'a', title: 'A' },
  ];
  const goalsB = [
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
  ];

  const signatureA = createReminderSignature(plan, goalsA);
  const signatureB = createReminderSignature(plan, goalsB);
  assert.equal(signatureA, signatureB);
});
