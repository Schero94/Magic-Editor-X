import { getFetchClient } from '../utils/fetch-client';
import { API } from '../utils/api';

/**
 * Paywall offers for the break block's select and the field option (2.26,
 * `GET /magic-editor-x/agentic/offers`: id, title, state). Loaded once per page
 * and shared by every field and break; a failed load is tried again on the
 * next call. Uses `getFetchClient` like the editor config, so an unmounting
 * component never aborts the shared request.
 */

let pending = null;

/** Drops the loaded list (tests, and after the configuration changed). */
export const resetOffersCache = () => {
  pending = null;
};

/**
 * The configured paywall offers.
 * @returns {Promise<Array<{ id: string, title: string, state: 'active'|'scheduled'|'expired'|'unavailable' }>>} Offers.
 */
export const loadOffers = () => {
  if (!pending) {
    pending = getFetchClient()
      .get(API.agenticOffers)
      .then((response) => {
        const list = response && response.data && response.data.data;
        return Array.isArray(list) ? list : [];
      });
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
};
