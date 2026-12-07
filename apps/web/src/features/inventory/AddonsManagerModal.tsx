import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Plus, Trash2, Edit3, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../../stores/authStore';
import { IngredientSearchSelect } from './IngredientSearchSelect';
import { SearchableSelect } from '../../components/ui/SearchableSelect';

export interface ProductAddonItem {
  id: string;
  name: string;
  description?: string | null;
  priceUsd: number;
  currency: 'USD' | 'VES';
  ingredientProductId?: string | null;
  ingredientQuantity?: number | null;
  ingredientUnitOfMeasure?: string | null;
  ingredientSku?: string | null;
  ingredientName?: string | null;
  ingredientBaseUnit?: string | null;
  isActive: boolean;
}

interface SimpleProductOption {
  id: string;
  sku: string;
  name: string;
  unitOfMeasure: string;
}

interface AddonsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: SimpleProductOption[];
  unitsOfMeasure: { code: string; name: string }[];
  onChanged?: () => void;
}

export const AddonsManagerModal: React.FC<AddonsManagerModalProps> = ({
  isOpen,
  onClose,
  products,
  unitsOfMeasure,
  onChanged,
}) => {
  const token = useAuthStore((s) => s.token);
  const [addons, setAddons] = useState<ProductAddonItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceUsd, setPriceUsd] = useState<string>('0');
  const [ingredientProductId, setIngredientProductId] = useState('');
  const [ingredientQuantity, setIngredientQuantity] = useState<string>('');
  const [ingredientUnitOfMeasure, setIngredientUnitOfMeasure] = useState('GR');
  const [isActive, setIsActive] = useState(true);

  const fetchAddons = async () => {
    setLoading(true);
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch('/api/inventory/addons', { headers });
      if (res.ok) {
        const json = await res.json();
        setAddons(json.success && Array.isArray(json.data) ? json.data : []);
      }
    } catch {
      toast.error('No se pudieron cargar los adicionales');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchAddons();
    }
  }, [isOpen]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setPriceUsd('0');
    setIngredientProductId('');
    setIngredientQuantity('');
    setIngredientUnitOfMeasure('GR');
    setIsActive(true);
  };

  const handleEdit = (addon: ProductAddonItem) => {
    setEditingId(addon.id);
    setName(addon.name);
    setDescription(addon.description || '');
    setPriceUsd(String(addon.priceUsd ?? 0));
    setIngredientProductId(addon.ingredientProductId || '');
    setIngredientQuantity(addon.ingredientQuantity ? String(addon.ingredientQuantity) : '');
    setIngredientUnitOfMeasure(addon.ingredientUnitOfMeasure || addon.ingredientBaseUnit || 'GR');
    setIsActive(addon.isActive);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('El nombre del adicional es requerido');
      return;
    }

    setSaving(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        priceUsd: Number(priceUsd) || 0,
        currency: 'USD' as const,
        ingredientProductId: ingredientProductId || null,
        ingredientQuantity: ingredientProductId && ingredientQuantity ? Number(ingredientQuantity) : null,
        ingredientUnitOfMeasure: ingredientProductId ? ingredientUnitOfMeasure : null,
        isActive,
      };

      const url = editingId ? `/api/inventory/addons/${editingId}` : '/api/inventory/addons';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, { method, headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Error al guardar adicional');
      }

      toast.success(editingId ? 'Adicional actualizado' : 'Adicional creado');
      resetForm();
      await fetchAddons();
      onChanged?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al guardar adicional');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch(`/api/inventory/addons/${id}`, { method: 'DELETE', headers });
      if (!res.ok) throw new Error('Error al eliminar adicional');
      toast.success('Adicional eliminado');
      if (editingId === id) resetForm();
      await fetchAddons();
      onChanged?.();
    } catch {
      toast.error('No se pudo eliminar el adicional');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Catálogo de Adicionales & Modificadores" maxWidth="max-w-3xl">
      <div className="flex flex-col gap-4">
        <form
          onSubmit={handleSubmit}
          className="p-3 bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-lg space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Nombre del Adicional *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: Extra Queso, Sin Cebolla..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Costo Adicional (USD) (0 = Sin costo)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={priceUsd}
                onChange={(e) => setPriceUsd(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Descripción
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Descontar Ingrediente de Inventario (Opcional)
              </label>
              <IngredientSearchSelect
                options={products.map((p) => ({
                  id: p.id,
                  sku: p.sku,
                  name: p.name,
                  unitOfMeasure: p.unitOfMeasure || 'UND',
                }))}
                value={ingredientProductId}
                onChange={(pid) => {
                  setIngredientProductId(pid);
                  const found = products.find((p) => p.id === pid);
                  if (found) setIngredientUnitOfMeasure(found.unitOfMeasure || 'UND');
                }}
                allowEmpty
                emptyLabel="No descuenta inventario"
                placeholder="Buscar ingrediente por nombre o SKU..."
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Cantidad a descontar
              </label>
              <input
                type="number"
                min="0"
                step="any"
                disabled={!ingredientProductId}
                value={ingredientQuantity}
                onChange={(e) => setIngredientQuantity(e.target.value)}
                placeholder="Ej: 50"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Unidad
              </label>
              <SearchableSelect
                disabled={!ingredientProductId}
                value={ingredientUnitOfMeasure}
                onChange={(e) => setIngredientUnitOfMeasure(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg disabled:opacity-50"
              >
                {unitsOfMeasure.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.code} - {u.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded"
              />
              <span>Adicional Activo</span>
            </label>
            <div className="flex items-center gap-2">
              {editingId && (
                <Button type="button" variant="outline" size="sm" onClick={resetForm} className="rounded-lg">
                  <X className="w-3.5 h-3.5 mr-1" />
                  Cancelar edición
                </Button>
              )}
              <Button type="submit" size="sm" disabled={saving} className="rounded-lg">
                {editingId ? <Check className="w-3.5 h-3.5 mr-1" /> : <Plus className="w-3.5 h-3.5 mr-1" />}
                <span>{saving ? 'Guardando...' : editingId ? 'Actualizar Adicional' : 'Crear Adicional'}</span>
              </Button>
            </div>
          </div>
        </form>

        <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 sticky top-0">
              <tr>
                <th className="px-3 py-2">Adicional</th>
                <th className="px-3 py-2 text-right">Costo (USD)</th>
                <th className="px-3 py-2">Consumo Inventario</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-neutral-400">
                    Cargando adicionales...
                  </td>
                </tr>
              ) : addons.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-neutral-400">
                    No hay adicionales registrados aún. Crea uno arriba (ej. Extra Queso, Tocineta, Sin Cebolla).
                  </td>
                </tr>
              ) : (
                addons.map((a) => (
                  <tr key={a.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-neutral-900 dark:text-neutral-100">{a.name}</div>
                      {a.description && <div className="text-[11px] text-neutral-500">{a.description}</div>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {a.priceUsd > 0 ? `$${a.priceUsd.toFixed(2)}` : <Badge variant="neutral">Sin costo</Badge>}
                    </td>
                    <td className="px-3 py-2 text-neutral-600 dark:text-neutral-400">
                      {a.ingredientName
                        ? `${a.ingredientQuantity || 0} ${a.ingredientUnitOfMeasure || a.ingredientBaseUnit || ''} de ${a.ingredientName}`
                        : 'Solo nota / precio'}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={a.isActive ? 'success' : 'neutral'}>
                        {a.isActive ? 'Activo' : 'Inactivo'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => handleEdit(a)}
                        className="p-1 text-neutral-500 hover:text-sky-600"
                        title="Editar"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(a.id)}
                        className="p-1 text-neutral-500 hover:text-rose-600"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};
