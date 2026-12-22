'use client';
/* eslint-disable react/no-unescaped-entities */

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { AutoGrowingTextarea } from '@/components/ui/auto-growing-textarea';
import { Button } from '@/components/ui/button';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import type { EstimateItem } from '@/lib/pricing/engine';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

interface EditableEstimateRowProps {
  item: EstimateItem;
  itemIndex: number;
  categoryIndex: number;
  isEditing: boolean;
  viewMode: 'client' | 'detailed' | 'internal';
  onItemChange: (categoryIndex: number, itemIndex: number, field: keyof EstimateItem, value: string | number | undefined) => void;
  onDelete: (categoryIndex: number, itemIndex: number) => void;
  formatCurrency: (amount: number) => string;
  calculateMargin: (item: EstimateItem) => { margin: number; marginPercent: number } | null;
  onDuplicate: (categoryIndex: number, itemIndex: number) => void;
  onMove: (categoryIndex: number, itemIndex: number, direction: -1 | 1) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export default function EditableEstimateRow({
  item,
  itemIndex,
  categoryIndex,
  isEditing,
  viewMode,
  onItemChange,
  onDelete,
  formatCurrency,
  calculateMargin,
  onDuplicate,
  onMove,
  canMoveUp,
  canMoveDown,
}: EditableEstimateRowProps) {
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const margin = viewMode === 'internal' ? calculateMargin(item) : null;

  const lineNumber = `${categoryIndex + 1}.${itemIndex + 1}`;

  const handleChange = (field: keyof EstimateItem, value: string) => {
    // An emptied internal cost is unknown, not free.
    if ((field === 'materials_cost' || field === 'labor_cost') && value === '') return onItemChange(categoryIndex, itemIndex, field, undefined);
    const numericValue = ['quantity', 'unit_price_ht', 'tva_percent', 'materials_cost', 'labor_cost'].includes(field)
      ? parseFloat(value) || 0
      : value;
    onItemChange(categoryIndex, itemIndex, field, numericValue);
  };

  return (
    <tr
      className={`border-b border-gray-800 ${itemIndex % 2 === 0 ? 'bg-brand-darkCard' : 'bg-brand-darkLight'} hover:bg-brand-dark transition-colors`}
    >
      <td className="min-w-72 whitespace-normal break-words p-3 align-top text-sm text-white">
        {isEditing ? (
          <div className="space-y-2">
            <AutoGrowingTextarea
              aria-label="Intitulé du poste"
              value={item.poste}
              rows={2}
              onChange={(e) => handleChange('poste', e.target.value)}
              className="min-h-14 bg-brand-darkLight text-sm font-medium leading-5 text-white border-gray-700"
            />
            <AutoGrowingTextarea
              aria-label="Description technique du poste"
              value={item.description}
              rows={2}
              onChange={(e) => handleChange('description', e.target.value)}
              className="min-h-14 bg-brand-darkLight text-xs leading-5 text-gray-200 border-gray-700"
            />
          </div>
        ) : (
          <div className="space-y-1">
            <p className="font-medium leading-5"><span className="mr-2 text-xs text-gray-500">{categoryIndex + 1}.{itemIndex + 1}</span>{item.poste}</p>
            {item.description && <p className="whitespace-pre-wrap break-words text-xs font-normal leading-5 text-gray-400">{item.description}</p>}
            {viewMode === 'detailed' && (typeof item.materials_cost === 'number' || typeof item.labor_cost === 'number') && (
              <div className="space-y-0.5 pt-1 text-xs font-normal text-gray-500">
                {typeof item.materials_cost === 'number' && <div className="text-gray-400">Matériaux: {formatCurrency(item.materials_cost)}</div>}
                {typeof item.labor_cost === 'number' && <div className="text-gray-400">Main-d'œuvre: {formatCurrency(item.labor_cost)}</div>}
              </div>
            )}
          </div>
        )}
      </td>
      <>
          <td className="w-20 p-3 text-center text-sm text-gray-300">
            {isEditing ? (
              <Input
                type="number"
                inputMode="decimal"
                aria-label={`Quantité, ligne ${lineNumber}`}
                value={item.quantity}
                onChange={(e) => handleChange('quantity', e.target.value)}
                className="h-8 text-sm w-20 bg-brand-darkLight border-gray-700 text-white"
                min="0"
                step="0.01"
              />
            ) : (
              item.quantity
            )}
          </td>
          <td className="w-20 p-3 text-center text-xs text-gray-300">
            {isEditing ? (
              <Input
                aria-label={`Unité, ligne ${lineNumber}`}
                value={item.unit}
                onChange={(e) => handleChange('unit', e.target.value)}
                className="h-8 text-xs w-20 bg-brand-darkLight border-gray-700 text-white"
              />
            ) : (
              item.unit
            )}
          </td>
          <td className="w-28 p-3 text-right text-sm text-gray-300">
            {isEditing ? (
              <Input
                type="number"
                inputMode="decimal"
                aria-label={`Prix unitaire HT, ligne ${lineNumber}`}
                value={item.unit_price_ht}
                onChange={(e) => handleChange('unit_price_ht', e.target.value)}
                className="h-8 text-sm w-28 bg-brand-darkLight border-gray-700 text-white"
                min="0"
                step="0.01"
              />
            ) : (
              formatCurrency(item.unit_price_ht)
            )}
          </td>
          <td className="w-28 p-3 text-right font-semibold text-sm text-white">{formatCurrency(item.amount_ht)}</td>
          <td className="w-20 p-3 text-center text-xs text-gray-300">
            {isEditing ? (
              <Input
                type="number"
                inputMode="decimal"
                aria-label={`TVA (%), ligne ${lineNumber}`}
                value={item.tva_percent}
                onChange={(e) => handleChange('tva_percent', e.target.value)}
                className="h-8 text-xs w-16 bg-brand-darkLight border-gray-700 text-white"
                min="0"
                max="100"
                step="0.1"
              />
            ) : (
              `${item.tva_percent}%`
            )}
          </td>
      </>
      <td className="w-28 p-3 text-right font-bold text-brand-green text-sm">
        {formatCurrency(item.amount_ttc)}
      </td>
      {viewMode === 'internal' && (
        <>
          <td className="p-3 text-right text-sm text-gray-300">
            {isEditing ? <Input type="number" inputMode="decimal" aria-label={`Coût matériaux, ligne ${lineNumber}`} placeholder="Inconnu" value={item.materials_cost ?? ''} onChange={(e) => handleChange('materials_cost', e.target.value)} className="h-8 w-24 bg-brand-darkLight border-gray-700 text-white" min="0" step="0.01" /> : (typeof item.materials_cost === 'number' ? formatCurrency(item.materials_cost) : '—')}
          </td>
          <td className="p-3 text-right text-sm text-gray-300">
            {isEditing ? <Input type="number" inputMode="decimal" aria-label={`Coût main-d’œuvre, ligne ${lineNumber}`} placeholder="Inconnu" value={item.labor_cost ?? ''} onChange={(e) => handleChange('labor_cost', e.target.value)} className="h-8 w-24 bg-brand-darkLight border-gray-700 text-white" min="0" step="0.01" /> : (typeof item.labor_cost === 'number' ? formatCurrency(item.labor_cost) : '—')}
          </td>
          <td className="p-3 text-right text-brand-green font-semibold text-sm">
            {margin ? formatCurrency(margin.margin) : '—'}
          </td>
          <td className="p-3 text-right text-brand-green font-semibold text-sm">
            {margin ? `${margin.marginPercent.toFixed(1)}%` : '—'}
          </td>
        </>
      )}
      {isEditing && (
        <td className="p-3 text-center">
          <div className="flex items-center justify-center gap-1">
            <Button type="button" variant="ghost" size="sm" disabled={!canMoveUp} aria-label="Monter la ligne" onClick={() => onMove(categoryIndex, itemIndex, -1)} className="h-8 w-8 p-0"><ArrowUp className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="sm" disabled={!canMoveDown} aria-label="Descendre la ligne" onClick={() => onMove(categoryIndex, itemIndex, 1)} className="h-8 w-8 p-0"><ArrowDown className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="sm" aria-label="Dupliquer la ligne" onClick={() => onDuplicate(categoryIndex, itemIndex)} className="h-8 w-8 p-0"><Copy className="h-4 w-4" /></Button>
            <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Supprimer la ligne"
                className="h-8 w-8 p-0 text-red-400 hover:text-red-300 hover:bg-red-500/10"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="bg-brand-darkCard border-gray-800">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-white">Confirmer la suppression</AlertDialogTitle>
                <AlertDialogDescription className="text-gray-400">
                  Êtes-vous sûr de vouloir supprimer cette ligne? Cette action est irréversible et
                  les totaux seront recalculés automatiquement.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    onDelete(categoryIndex, itemIndex);
                    setShowDeleteDialog(false);
                  }}
                  className="bg-red-600 hover:bg-red-700"
                >
                  Supprimer
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
            </AlertDialog>
          </div>
        </td>
      )}
    </tr>
  );
}
