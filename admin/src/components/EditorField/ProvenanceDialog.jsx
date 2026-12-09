import { useId, useState } from 'react';
import { useIntl } from 'react-intl';
import { Box, Button, Checkbox, Flex, Modal, Radio, Typography } from '@strapi/design-system';
import { WarningCircle } from '@strapi/icons';
import { compareOrigins, provenanceLabel } from '../../../../shared/provenance.mjs';
import { TouchModalContent } from '../ui/touch';

/**
 * "AI labelling" (2.30, More tools): how AI contributed to this field and whether a person
 * reviewed it. One choice and one checkbox; the site's label text is previewed when the site shows
 * one. Applying changes the form value (saved with the entry); nothing is sent before that.
 */

/**
 * @param {object} props - Props.
 * @param {Function} props.t - Translator.
 * @param {{ origin: string, editoriallyReviewed: boolean, reviewedAt?: string, updatedBy?: string }|null} props.record - Current record.
 * @param {{ enabled: boolean, text?: object }|null} props.label - Site label settings (`config.provenance.label`).
 * @param {string|null} props.locale - Content locale (for the label preview).
 * @param {boolean} props.readOnly - The field cannot be changed.
 * @param {(choice: { origin: string, editoriallyReviewed: boolean }) => void} props.onApply - Applies the choice.
 * @param {() => void} props.onClose - Closes the dialog.
 * @returns {JSX.Element} Dialog.
 */
export const ProvenanceDialog = ({ t, record, label, locale, readOnly, onApply, onClose }) => {
  const { formatDate } = useIntl();
  const id = useId();
  const [origin, setOrigin] = useState(record ? record.origin : 'human');
  const [reviewed, setReviewed] = useState(Boolean(record && record.editoriallyReviewed));
  const current = record ? record.origin : 'human';
  const effectiveReviewed = origin !== 'human' && reviewed;
  const unchanged =
    origin === current &&
    effectiveReviewed === Boolean(record && record.editoriallyReviewed) &&
    Boolean(record);
  const lowering = compareOrigins(origin, current) < 0;
  const reviewedOn =
    effectiveReviewed && record && record.editoriallyReviewed && record.reviewedAt
      ? formatDate(`${record.reviewedAt}T12:00:00`, { dateStyle: 'medium' })
      : null;
  const preview =
    label && label.enabled
      ? provenanceLabel({ origin, editoriallyReviewed: effectiveReviewed }, { text: label.text, locale })
      : '';

  const apply = () => {
    onApply({ origin, editoriallyReviewed: effectiveReviewed });
  };

  return (
    <Modal.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <TouchModalContent aria-describedby={undefined} data-testid="mex-provenance-dialog">
        <Modal.Header closeLabel={t('editor.provenance.close', 'Close')}>
          <Modal.Title>{t('editor.provenance.title', 'AI labelling')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={5}>
            <Typography variant="omega" textColor="neutral800" id={`${id}-intro`}>
              {t(
                'editor.provenance.intro',
                'Record how AI contributed to this field. Accepted AI and agent suggestions mark it as AI-assisted automatically.'
              )}
            </Typography>
            <Flex direction="column" alignItems="stretch" gap={2}>
              <Typography variant="pi" fontWeight="bold" textColor="neutral800" id={`${id}-origin`}>
                {t('editor.provenance.origin', 'Origin of the text')}
              </Typography>
              <Radio.Group
                aria-labelledby={`${id}-origin`}
                value={origin}
                onValueChange={setOrigin}
                disabled={readOnly}
              >
                <Radio.Item value="human">{t('editor.provenance.human', 'Written by people')}</Radio.Item>
                <Radio.Item value="ai-assisted">
                  {t(
                    'editor.provenance.aiAssisted',
                    'AI-assisted: written by people with accepted AI suggestions'
                  )}
                </Radio.Item>
                <Radio.Item value="ai-generated">
                  {t('editor.provenance.aiGenerated', 'AI-generated: largely produced by AI')}
                </Radio.Item>
              </Radio.Group>
            </Flex>
            {origin !== 'human' ? (
              <Flex direction="column" alignItems="stretch" gap={1}>
                <Checkbox
                  checked={reviewed}
                  onCheckedChange={(value) => setReviewed(value === true)}
                  disabled={readOnly}
                  aria-describedby={`${id}-reviewed`}
                  data-testid="mex-provenance-reviewed"
                >
                  {t('editor.provenance.reviewed', 'Editorially reviewed')}
                </Checkbox>
                <Typography variant="pi" textColor="neutral600" id={`${id}-reviewed`}>
                  {reviewedOn
                    ? t(
                        'editor.provenance.reviewedOn',
                        'Reviewed on {date}. A person checked the substance and the facts, and the publisher takes editorial responsibility.',
                        { date: reviewedOn }
                      )
                    : t(
                        'editor.provenance.reviewedHint',
                        'A person checked the substance and the facts, and the publisher takes editorial responsibility. Saved with today’s date.'
                      )}
                </Typography>
              </Flex>
            ) : null}
            {lowering ? (
              <Box
                padding={3}
                background="warning100"
                hasRadius
                borderColor="warning200"
                role="status"
                data-testid="mex-provenance-lowering"
              >
                <Flex gap={2} alignItems="flex-start">
                  <WarningCircle fill="warning600" aria-hidden focusable={false} />
                  <Typography variant="pi" textColor="neutral800">
                    {t(
                      'editor.provenance.lowering',
                      'You are lowering the label. Do this only when no AI-generated text remains in this field.'
                    )}
                  </Typography>
                </Flex>
              </Box>
            ) : null}
            <Box background="neutral100" padding={3} hasRadius>
              <Flex direction="column" alignItems="stretch" gap={1}>
                <Typography variant="sigma" textColor="neutral600">
                  {t('editor.provenance.readers', 'What readers see')}
                </Typography>
                <Typography variant="omega" textColor="neutral800" data-testid="mex-provenance-preview">
                  {preview
                    ? preview
                    : label && label.enabled
                      ? t('editor.provenance.noLabelHuman', 'No label: the text is written by people.')
                      : t(
                          'editor.provenance.labelOff',
                          'No label: your site does not show one. The information is still saved with the content.'
                        )}
                </Typography>
              </Flex>
            </Box>
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{t('editor.provenance.cancel', 'Cancel')}</Button>
          </Modal.Close>
          <Button onClick={apply} disabled={readOnly || unchanged} data-testid="mex-provenance-apply">
            {t('editor.provenance.apply', 'Apply')}
          </Button>
        </Modal.Footer>
      </TouchModalContent>
    </Modal.Root>
  );
};

export default ProvenanceDialog;
