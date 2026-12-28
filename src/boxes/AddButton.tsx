import { Button } from "../components/Button";
import { Icon } from "../components/Icon";

export function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <Button onClick={onClick}>
      <Icon name="add" />
      Add box
    </Button>
  );
}
