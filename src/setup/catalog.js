const data = require('../data/extensions.json');

function loadCatalog() {
  return data.categories;
}

// Tools of the selected categories, each carrying its category id — the
// shape every plan entry expects (untangle #54: the wizard used to fake the
// category with the tool id because this function dropped it).
function getToolsByCategories(categoryIds) {
  const categories = loadCatalog();
  const selected = categories.filter(cat => categoryIds.includes(cat.id));
  return selected.flatMap(cat => cat.tools.map(t => ({ ...t, category: cat.id })));
}

// id → catalog tool (with category) — the one byId index (untangle #54:
// every consumer rebuilt its own).
function catalogIndex() {
  return new Map(loadCatalog().flatMap(c => c.tools.map(t => [t.id, { ...t, category: c.id }])));
}

module.exports = { loadCatalog, getToolsByCategories, catalogIndex };
