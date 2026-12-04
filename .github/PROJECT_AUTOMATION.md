# Project automation setup

The `Add work to project` workflow automatically adds new or reopened issues and pull requests from this repository to [Donlawat129's Project 11](https://github.com/users/Donlawat129/projects/11/views/2).

## One-time setup

1. Sign in as a GitHub user who can edit Project 11.
2. Make sure that account also has access to `Ocean104Hz/ionflow-factory-platform`.
3. Create a personal access token (classic) for that account with the `project` and `repo` scopes. A classic token is used here because the Project and repository have different owners.
4. Open this repository's **Settings > Secrets and variables > Actions**.
5. Create a repository secret named `PROJECT_PAT` and paste the token as its value.

The normal GitHub `GITHUB_TOKEN` cannot update a user-owned Project, so this secret is required.

## How to use it

- Create an issue for a piece of work and set its **Assignee** to the person responsible.
- The workflow adds the issue to Project 11 automatically.
- Opening a pull request also adds that pull request to the same Project.
- The workflow uses the issue or pull request node ID to add the original item across owners. It never checks out or runs pull request code.
- Configure the Project's built-in workflows to set the initial status and move closed issues or merged pull requests to `Done`. This keeps status rules in the Project, where column names can be changed without editing this workflow.

If the Project changes later, update its owner and number in the GraphQL query in `.github/workflows/add-to-project.yml` and replace `PROJECT_PAT` with a token that can edit the new Project.

## Verify the setup

Open a draft pull request against the default branch. Check that **Add work to project** succeeds in Actions and that the same pull request appears on Project 11.
