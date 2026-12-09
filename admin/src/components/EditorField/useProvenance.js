import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cleanProvenance, editorChoice, markAiChange } from '../../../../shared/provenance.mjs';

/**
 * The AI provenance record of a form value (null when it has none).
 * @param {unknown} value - Form value.
 * @returns {object|null} Clean record.
 */
const recordOf = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? cleanProvenance(value.provenance) : null;

/**
 * Same record, including the time and source of its last change.
 * @param {object|null} a - Record.
 * @param {object|null} b - Record.
 * @returns {boolean} Result.
 */
const identical = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

/**
 * 2.30 AI provenance of one editor field: the record of the value, the automatic mark after an
 * accepted AI or agent change, and the editor's choice in the field dialog. The record lives in a
 * ref that the field's emit copies into every value it hands to the form, so it is saved with the
 * content; an empty field keeps it (an undo brings the content back with its record).
 *
 * The record is kept even while `enabled` is false (a value saved while the feature was on keeps
 * its record); only the automatic mark needs `enabled`.
 * @param {object} options - Options.
 * @param {boolean} options.enabled - `provenance.enabled` from the plugin config.
 * @param {unknown} options.value - Form value of the field.
 * @param {{ current: object|null }} options.ref - The field's ref that holds the record (read by its emit).
 * @param {{ current: unknown }} options.lastEmittedValueRef - The object the field handed to the form last.
 * @param {(result: { record: object, raised: boolean, reviewReset: boolean }) => void} [options.onAutoMark] -
 *   Called after an automatic mark (to tell the editor).
 * @returns {{ record: object|null, markAi: (by?: 'ai'|'agent') => object|null, choose: (choice: object) => object|null }}
 *   Current record, the automatic mark and the editor's choice.
 */
export const useProvenance = ({ enabled, value, ref, lastEmittedValueRef, onAutoMark }) => {
  const [record, setRecord] = useState(() => recordOf(value));
  // The field's emit reads the ref; it follows the state (the mark and the choice also set it at once).
  useLayoutEffect(() => {
    ref.current = record;
  }, [ref, record]);
  const onAutoMarkRef = useRef(onAutoMark);
  useEffect(() => {
    onAutoMarkRef.current = onAutoMark;
  }, [onAutoMark]);

  // Values from outside the field (load, save, discard, another locale) bring their own record.
  useEffect(() => {
    if (value === null || value === undefined) return;
    if (value === lastEmittedValueRef.current) return;
    const incoming = recordOf(value);
    if (identical(incoming, ref.current)) return;
    ref.current = incoming;
    setRecord(incoming);
  }, [value, ref, lastEmittedValueRef]);

  const markAi = useCallback(
    (by = 'ai') => {
      if (!enabled) return null;
      const result = markAiChange(ref.current, { by });
      ref.current = result.record;
      setRecord(result.record);
      if (onAutoMarkRef.current) onAutoMarkRef.current(result);
      return result;
    },
    [enabled, ref]
  );

  const choose = useCallback(
    (choice) => {
      const next = editorChoice(ref.current, choice);
      if (!next) return null;
      ref.current = next;
      setRecord(next);
      return next;
    },
    [ref]
  );

  return { record, markAi, choose };
};

export default useProvenance;
