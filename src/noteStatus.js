function noteStatus(inspect, changed) {
  const records = new Map();
  function check(key, force = false) {
    const previous = records.get(key);
    if (previous && !force) return previous.pending;
    const record = { value: previous?.value ?? null };
    records.set(key, record);
    record.pending = Promise.resolve()
      .then(() => inspect(key))
      .then(
        (info) => info.exists,
        () => "error",
      )
      .then((value) => {
        if (records.get(key) === record && value !== record.value) {
          record.value = value;
          changed();
        }
        return value;
      });
    return record.pending;
  }
  return {
    check,
    value: (key) => records.get(key)?.value ?? null,
    record(key, value) {
      const previous = records.get(key);
      records.set(key, { value });
      if (previous?.value !== value) changed();
    },
  };
}
module.exports = { noteStatus };
