export const CLI_COMMAND_NAME = "oorty";
export const CLI_PROCESS_NAME = "oorty-cli";

interface ProcessTitleTarget {
  title: string;
}

export const setCliProcessTitle = (
  target: ProcessTitleTarget = process,
): void => {
  target.title = CLI_PROCESS_NAME;
};
