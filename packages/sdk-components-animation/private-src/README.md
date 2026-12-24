# sdk-components-animation

Private part of sdk-components-animation

## Installation

```bash
# When working on PR etc, this command will try to switch submodules on the same branch as the parent repository and then fetch/pull the latest changes
./submodules.sh
```

## Development

```bash
# see above
./submodules.sh
```

In most cases just work inside the submodule folder like with any other repository.

### Logic for Repository Checkout in GitHub Actions

1. **Submodule Branch Checkout**:

   - If the submodule has a branch with the **same name** as the parent repository's current branch, that branch is used for checkout.
   - If the submodule does **not** have a matching branch, the `main` branch (or a default branch) is used instead.

2. **Pull Request Merge Restrictions**:
   - If the submodule has a branch with the **same name** as the parent repository's branch, you **cannot merge the parent repository's pull request** until the corresponding submodule branch is merged first.
   - This ensures that changes in the submodule are properly reviewed and integrated before the parent repository is updated.
