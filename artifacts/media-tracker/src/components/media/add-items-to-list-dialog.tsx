import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AddItemsToListPanel } from "@/components/media/add-items-to-list-panel";

interface AddItemsToListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listId: number;
  listMembershipKeys: Set<string>;
}

export function AddItemsToListDialog({
  open,
  onOpenChange,
  listId,
  listMembershipKeys,
}: AddItemsToListDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add titles</DialogTitle>
          <DialogDescription>
            Search your library and TMDB. Titles you already track show their watch status.
          </DialogDescription>
        </DialogHeader>
        <AddItemsToListPanel
          listId={listId}
          listMembershipKeys={listMembershipKeys}
          embedded
        />
      </DialogContent>
    </Dialog>
  );
}
