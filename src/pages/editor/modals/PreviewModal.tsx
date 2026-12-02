import { useState } from 'react';
import { motion } from 'framer-motion';
import { getDevice } from '@/data/devices';
import { useEditor } from '@/store/editorStore';
import { useEffectiveLiveData } from '@/store/liveDataStore';
import { WatchfaceSVG } from '@/components/watchface/WatchfaceSVG';
import { Modal } from '@/components/common/Ui';
import { variantFilterSvg } from '@/lib/colorVariants';
import './modals.scss';

export function PreviewModal() {
  const open = useEditor((s) => s.previewOpen);
  const setOpen = useEditor((s) => s.setPreviewOpen);
  const project = useEditor((s) => s.project);
  const liveData = useEffectiveLiveData();
  const data = { ...liveData, language: project.language, stepsGoal: project.stepsGoal };
  const [mode, setMode] = useState<'normal' | 'aod'>('normal');
  const device = getDevice(project.deviceId);
  const aod = mode === 'aod';
  const previewVariantId = useEditor((s) => s.previewVariantId);
  const setPreviewVariant = useEditor((s) => s.setPreviewVariant);
  const variants = device.brand === 'garmin' ? project.colorVariants ?? [] : [];
  const variant = variants.find((v) => v.id === previewVariantId);

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={`Preview — ${project.name}`} width={560}>
      <div className="preview">
        <div className="preview__toggle segment-field">
          <button className={!aod ? 'is-active' : ''} onClick={() => setMode('normal')}>
            Active
          </button>
          <button className={aod ? 'is-active' : ''} onClick={() => setMode('aod')}>
            Always-On
          </button>
        </div>
        {variants.length > 0 && (
          <div className="preview__toggle preview__variants segment-field">
            <button className={!variant ? 'is-active' : ''} onClick={() => setPreviewVariant(null)}>
              {project.colorVariantBaseName || 'Original'}
            </button>
            {variants.map((v) => (
              <button
                key={v.id}
                className={variant?.id === v.id ? 'is-active' : ''}
                onClick={() => setPreviewVariant(v.id)}
              >
                {v.name}
              </button>
            ))}
          </div>
        )}
        {variant && (
          <svg
            width="0"
            height="0"
            style={{ position: 'absolute' }}
            aria-hidden
            dangerouslySetInnerHTML={{ __html: `<defs>${variantFilterSvg('sylar-variant-modal', variant)}</defs>` }}
          />
        )}
        <motion.div
          key={mode}
          className={`preview__bezel preview__bezel--${device.shape}`}
          initial={{ opacity: 0, scale: 0.92, rotateY: 20 }}
          animate={{ opacity: 1, scale: 1, rotateY: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          style={{
            aspectRatio: `${device.width} / ${device.height}`,
            filter: variant ? 'url(#sylar-variant-modal)' : undefined,
          }}
        >
          <WatchfaceSVG
            device={device}
            elements={aod ? project.aod : project.normal}
            background={aod ? project.aodBackgroundColor : project.backgroundColor}
            data={data}
            aodDim={aod}
          />
        </motion.div>
        <p className="preview__caption">
          {device.name} · {device.screen} · live data
          {aod && project.aod.length === 0 && ' — AOD layout is empty'}
        </p>
      </div>
    </Modal>
  );
}
