import React from 'react';
import { BottomSheet } from './BottomSheet';

interface FullscreenModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  zIndex?: number;
  headerCenter?: React.ReactNode;
}

export const FullscreenModal: React.FC<FullscreenModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  zIndex = 100,
  headerCenter,
}) => (
  <BottomSheet
    isOpen={isOpen}
    onClose={onClose}
    title={title}
    zIndex={zIndex}
    fullHeight={true}
    headerCenter={headerCenter}
  >
    {children}
  </BottomSheet>
);
