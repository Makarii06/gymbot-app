import React from 'react';
import { BottomSheet } from './BottomSheet';

interface PopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  zIndex?: number;
}

export const PopupModal: React.FC<PopupModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  zIndex = 150,
}) => (
  <BottomSheet
    isOpen={isOpen}
    onClose={onClose}
    title={title}
    zIndex={zIndex}
    fullHeight={false}
  >
    {children}
  </BottomSheet>
);
