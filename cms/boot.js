// Loads the dashboard only for a signed-in user; everyone else goes to the login page.
import { currentUser } from "/login/auth.js";
if (!currentUser()) location.replace("/login/");
else import("/cms/cms.js");
