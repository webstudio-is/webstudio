import { useMemo } from "react";
import { useStore } from "@nanostores/react";
import { Flex, Text } from "@webstudio-is/design-system";
import { ROOT_INSTANCE_ID, type Instance } from "@webstudio-is/sdk";
import { $instances, $pages } from "~/shared/sync/data-stores";
import { $virtualInstances } from "~/shared/nano-states";
import { getInstanceLabel } from "~/builder/shared/instance-label";
import { buildInstancePath } from "~/shared/instance-utils/lookup";

type InstancePathFooterProps = {
  instanceId: Instance["id"];
};

export const InstancePathFooter = ({ instanceId }: InstancePathFooterProps) => {
  const instances = useStore($instances);
  const virtualInstances = useStore($virtualInstances);
  const pages = useStore($pages);

  const path = useMemo(() => {
    if (instanceId === ROOT_INSTANCE_ID) {
      const rootInstance = virtualInstances.get(ROOT_INSTANCE_ID);
      return rootInstance ? [getInstanceLabel(rootInstance)] : undefined;
    }
    if (!pages || !instances || !instances.has(instanceId)) {
      return;
    }
    return buildInstancePath(instanceId, pages, instances);
  }, [instanceId, pages, instances, virtualInstances]);

  if (!path) {
    return;
  }

  return (
    <Flex grow>
      <Text color="moreSubtle" truncate>
        /{path.join("/")}
      </Text>
    </Flex>
  );
};
