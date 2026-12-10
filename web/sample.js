// What a brand-new browser copy starts with, so the app is never an empty box.
// Invented data — it is replaced the moment you import your own store.

const at = (days, hour = 17, min = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, min, 0, 0);
  return d.toISOString();
};

export function seed(store) {
  const work = store.addProject('Work');
  const personal = store.addProject('Personal');
  const urgent = store.tagNamed('urgent');
  const deep = store.tagNamed('deep-work');

  store.add({ title: 'Send the quarterly update', projectID: work.id, status: 'active',
    priority: 3, due: at(0, 16), tagIDs: [urgent.id], estimateHours: 1.5,
    checkpoints: [
      { id: crypto.randomUUID(), title: 'Pull the numbers', done: true },
      { id: crypto.randomUUID(), title: 'Write the summary', done: false },
      { id: crypto.randomUUID(), title: 'Send it', done: false },
    ] });

  store.add({ title: 'Review the design handoff', projectID: work.id, status: 'active',
    priority: 2, due: at(-1, 11), kind: 'task' });

  store.add({ title: 'Ship the pricing page', projectID: work.id, kind: 'project',
    status: 'active', priority: 2, due: at(5), tagIDs: [deep.id], estimateHours: 12,
    checkpoints: [
      { id: crypto.randomUUID(), title: 'Copy for the three tiers', done: true },
      { id: crypto.randomUUID(), title: 'Build the layout', done: false },
      { id: crypto.randomUUID(), title: 'Mobile pass', done: false },
    ] });

  store.add({ title: 'Dentist', projectID: personal.id, kind: 'event',
    status: 'active', due: at(3, 14) });

  store.add({ title: 'Renew the travel insurance', projectID: personal.id,
    status: 'active', priority: 1, due: at(9) });

  const topic = store.addTopic('Learning SwiftUI');
  store.addResource(topic.id, 'https://developer.apple.com/tutorials/swiftui', 'Apple’s SwiftUI tutorials');
  store.addResource(topic.id, 'https://www.hackingwithswift.com/quick-start/swiftui', '100 Days of SwiftUI');
  store.addResource(topic.id, '', 'Ask Marta which book she recommended');

  const sys = store.addTopic('System design');
  store.addResource(sys.id, 'https://github.com/donnemartin/system-design-primer', 'The system design primer');

  store.seeded = true;
}
