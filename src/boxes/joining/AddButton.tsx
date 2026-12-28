import { Button } from "../../components/form/Button";
import { Icon } from "../../components/icons/Icon";

export function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <Button onClick={onClick}>
      <Icon name="add" />
      Add box
    </Button>
  );
}
