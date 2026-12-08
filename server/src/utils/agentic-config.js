'use strict';

/**
 * Whether the Magic Agentic Web output (2.21) is on: `agentic.enabled` in the plugin config.
 * Reads the config defensively, so code paths that run before the config is loaded (or test
 * doubles without a config) treat it as off.
 * @param {object} strapi - Strapi instance.
 * @returns {boolean} Result.
 */
const agenticEnabled = (strapi) => {
  const config = strapi && strapi.config && typeof strapi.config.get === 'function' ? strapi.config : null;
  const agentic = config ? config.get('plugin::magic-editor-x.agentic') : null;
  return Boolean(agentic && typeof agentic === 'object' && agentic.enabled === true);
};

module.exports = { agenticEnabled };
