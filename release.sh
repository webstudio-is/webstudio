#!/bin/bash

#
# Release Branch Creator Script
# -----------------------------
#
# DESCRIPTION:
#   This script automates the process of creating a release branch with the current date
#   in the format 'release-DD-MM-YYYY.staging'.
#
# FEATURES:
#   - Verifies you're on main/master branch before proceeding
#   - Checks for uncommitted changes
#   - Creates a release branch with today's date
#   - Creates an empty commit with message "build: Release DD-MM-YYYY"
#   - Provides a dry run mode (-d flag) to preview actions without making changes
#
# USAGE:
#   ./release.sh         # Create release branch
#   ./release.sh -d      # Dry run (show what would happen without making changes)
#
# REQUIREMENTS:
#   - Repository must be on main/master branch
#   - No uncommitted changes
#   - Git must be installed and properly configured
#

# Function to display error messages and exit
error_exit() {
    echo "ERROR: $1" >&2
    exit 1
}

# Parse command line arguments
DRY_RUN=false
while getopts "d" opt; do
    case $opt in
        d) DRY_RUN=true ;;
        *) error_exit "Usage: $0 [-d]" ;;
    esac
done

# Function to execute or simulate a command
run_cmd() {
    if [ "$DRY_RUN" = true ]; then
        echo "DRY RUN: Would execute: $*"
    else
        echo "Executing: $*"
        eval "$@" || error_exit "Command failed: $*"
    fi
}

# Exit immediately if a command exits with a non-zero status (unless in dry run)
if [ "$DRY_RUN" = false ]; then
    set -e
fi

echo "Mode: $([ "$DRY_RUN" = true ] && echo "DRY RUN (no changes will be made)" || echo "LIVE RUN")"

# 1. Check if on main branch for main repo (process is for debugging)
current_branch=$(git branch --show-current)
if [ "$current_branch" != "main" ] && [ "$current_branch" != "process" ]; then
    error_exit "You are not on the main or master branch. Please switch to main or master branch first."
fi

# 2. Check for uncommitted changes or untracked files in main repo
if [ -n "$(git status --porcelain)" ]; then
    error_exit "You have uncommitted changes or untracked files. Please commit or stash them first."
fi

# 3. Prepare release branch name with today's date
today=$(date +"%d-%m-%Y")
release_branch="release-${today}.staging"

# 4. If we've reached here, all checks passed, now make the changes
echo "All checks passed. Creating release branch..."

# Create the branch in main repo
echo "Creating release branch: $release_branch"
run_cmd "git checkout -b \"$release_branch\""

# Create an empty commit with release message
commit_date=$(date +"%d-%m-%Y")
run_cmd "git commit --allow-empty -m \"build: Release ${commit_date}\""

# 5. Success message
echo ""
if [ "$DRY_RUN" = true ]; then
    echo "DRY RUN COMPLETE. No changes were made."
    echo "To create the release branch for real, run without the -d flag."
else
    echo "Success! Release branch $release_branch is ready."
    echo "You can now push it to the remote with:"
    echo "git push -u origin $release_branch"
fi