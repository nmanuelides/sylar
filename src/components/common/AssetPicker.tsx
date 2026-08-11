import { useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { AssetItem } from '@/types/watchface';
import { useEditor } from '@/store/editorStore';
import { toast } from '@/store/toastStore';
import { uid } from '@/lib/uid';
import { Modal, Svg, UI_ICONS } from './Ui';
import './assetpicker.scss';

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (asset: AssetItem) => void;
}

export function AssetPicker({ open, onClose, onPick }: Props) {
  const assets = useEditor((s) => s.project.assets);
  const addAsset = useEditor((s) => s.addAsset);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFiles = (files: FileList | null) => {
    if (!files) return;
    const file = files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast(`${file.name} is not an image`, 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast(`${file.name} is over 2 MB — please use smaller assets`, 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const asset: AssetItem = { id: uid(), name: file.name, src: String(reader.result) };
      addAsset(asset);
      onPick(asset);
      onClose();
    };
    reader.readAsDataURL(file);
  };

  return (
    <Modal open={open} onClose={onClose} title="Replace image" width={560}>
      <div className="asset-picker">
        <div className="asset-picker__grid">
          <AnimatePresence>
            {assets.map((asset) => (
              <motion.button
                key={asset.id}
                className="asset-picker__item"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                whileHover={{ y: -2 }}
                title={asset.name}
                onClick={() => {
                  onPick(asset);
                  onClose();
                }}
              >
                <img src={asset.src} alt={asset.name} draggable={false} />
                <span>{asset.name}</span>
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
        {assets.length === 0 && (
          <p className="asset-picker__empty">No assets uploaded yet — upload one below.</p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button className="btn btn--outline asset-picker__upload" onClick={() => fileRef.current?.click()}>
          <Svg d={UI_ICONS.upload} size={13} />
          Upload new image
        </button>
      </div>
    </Modal>
  );
}
