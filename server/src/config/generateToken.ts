import jwt from "jsonwebtoken";
import { JwtPayload } from "../types/index.js";


export const generateToken =(payload:JwtPayload):string =>{
    return jwt.sign(payload,process.env.JWT_SECRET as string,
        {
            expiresIn:"7d"
        }
    )
}


