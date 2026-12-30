/** What is being dragged from the list of files: paths, one in each line. */
export const DRAGGED = "text/x-vault-path";
export const draggedPaths = (data: DataTransfer) => data.getData(DRAGGED).split("\n").filter(Boolean);
