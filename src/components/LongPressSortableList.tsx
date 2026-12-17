import React from 'react';
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {GripVertical} from 'lucide-react';

interface SortableItemProps {
  id: string;
  reorderEnabled: boolean;
  children: (dragProps: {isDragging: boolean}) => React.ReactNode;
}

const SortableRow: React.FC<SortableItemProps> = ({id, reorderEnabled, children}) => {
  const {attributes, listeners, setNodeRef, transform, transition, isDragging} = useSortable({
    id,
    disabled: !reorderEnabled,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
    touchAction: reorderEnabled ? 'none' : 'pan-y',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-no-swipe={reorderEnabled ? 'true' : undefined}
      className={`relative select-none ${isDragging ? 'opacity-90 scale-[1.01]' : ''}`}
      {...(reorderEnabled ? {...attributes, ...listeners} : {})}
    >
      <div className="flex items-stretch">
        {reorderEnabled && (
          <div
            className="flex items-center justify-center px-2.5 text-[#8C727D] dark:text-[#A48E96] cursor-grab active:cursor-grabbing shrink-0"
            aria-label="長押ししてドラッグで並べ替え"
          >
            <GripVertical className="w-5 h-5" />
          </div>
        )}
        <div className="flex-1 min-w-0">{children({isDragging})}</div>
      </div>
    </div>
  );
};

interface LongPressSortableListProps<T> {
  items: T[];
  getId: (item: T) => string;
  reorderEnabled: boolean;
  onReorder: (nextItems: T[]) => void;
  renderItem: (item: T, meta: {isDragging: boolean}) => React.ReactNode;
  className?: string;
}

export function LongPressSortableList<T>({
  items,
  getId,
  reorderEnabled,
  onReorder,
  renderItem,
  className = 'space-y-2',
}: LongPressSortableListProps<T>) {
  // Touch long-press (280ms) for smartphones & tablets, smooth drag for desktop mouse
  const sensors = useSensors(
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 280,
        tolerance: 8,
      },
    }),
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const {active, over} = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((item) => getId(item) === active.id);
    const newIndex = items.findIndex((item) => getId(item) === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(items, oldIndex, newIndex));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={items.map(getId)} strategy={verticalListSortingStrategy}>
        <div className={className}>
          {items.map((item) => {
            const id = getId(item);
            return (
              <SortableRow key={id} id={id} reorderEnabled={reorderEnabled}>
                {(meta) => renderItem(item, meta)}
              </SortableRow>
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
}
