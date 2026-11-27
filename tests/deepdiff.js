module.exports = function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.flatMap(k => diff(a[k], b[k], path + '.' + k));
  }
  return [`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
};
