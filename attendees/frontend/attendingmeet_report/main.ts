// The participation report is a server-rendered document that Paged.js lays out into pages.
// Nothing here may take over that DOM; it only listens for clicks on the members.
import { runWhenReportExists } from './report';

runWhenReportExists();
